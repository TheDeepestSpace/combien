from __future__ import annotations

import csv
import io
import json
import sqlite3
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse

from app.db import Database
from app.deps import get_db
from app.models import (
    CsvColumnMapping,
    CsvImportResultOut,
    CsvPreviewOut,
    ImportMode,
    XlsmImportResultOut,
    XlsmPreviewOut,
)
from app.services.csv_importer import import_csv, preview_csv
from app.services.fx import convert_to_cad_strict, load_rate_map
from app.services.xlsm_importer import import_xlsm, preview_xlsm

router = APIRouter(prefix="/api/io", tags=["import-export"])


async def read_limited(file: UploadFile, request: Request) -> bytes:
    limit: int = request.app.state.config.max_upload_bytes
    buf = bytearray()
    while chunk := await file.read(1024 * 1024):
        buf.extend(chunk)
        if len(buf) > limit:
            raise HTTPException(status_code=413, detail=f"Upload exceeds {limit} bytes")
    return bytes(buf)


def snapshot_db(db: Database) -> None:
    """Copy the DB to a timestamped backup next to it before destructive imports."""
    if not db.db_path.exists():
        return
    dest = db.db_path.with_name(
        f"{db.db_path.name}.pre-import-{datetime.now():%Y%m%d-%H%M%S-%f}.bak"
    )
    dst = sqlite3.connect(str(dest))
    try:
        with db.connection() as src:
            src.backup(dst)
    finally:
        dst.close()


@router.post("/xlsm/preview", response_model=XlsmPreviewOut)
async def xlsm_preview_endpoint(request: Request, file: UploadFile = File(...)) -> XlsmPreviewOut:
    data = await read_limited(file, request)
    try:
        return preview_xlsm(data)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid workbook: {exc}") from exc


@router.post("/xlsm/import", response_model=XlsmImportResultOut)
async def xlsm_import_endpoint(
    request: Request,
    file: UploadFile = File(...),
    mode: ImportMode = Form("replace"),
    create_placeholders: bool = Form(True),
    db: Database = Depends(get_db),
) -> XlsmImportResultOut:
    data = await read_limited(file, request)
    if mode == "replace":
        snapshot_db(db)
    try:
        with db.connection() as conn:
            return import_xlsm(
                conn=conn,
                data=data,
                mode=mode,
                create_placeholders=create_placeholders,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to import workbook: {exc}") from exc


@router.post("/csv/preview", response_model=CsvPreviewOut)
async def csv_preview_endpoint(request: Request, file: UploadFile = File(...)) -> CsvPreviewOut:
    data = await read_limited(file, request)
    return preview_csv(data)


@router.post("/csv/import", response_model=CsvImportResultOut)
async def csv_import_endpoint(
    request: Request,
    file: UploadFile = File(...),
    mapping_json: str = Form(...),
    db: Database = Depends(get_db),
) -> CsvImportResultOut:
    try:
        mapping = CsvColumnMapping.model_validate(json.loads(mapping_json))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid mapping: {exc}") from exc

    data = await read_limited(file, request)
    with db.connection() as conn:
        return import_csv(conn, data, mapping)


@router.get("/export/csv")
def export_transactions_csv(db: Database = Depends(get_db)) -> StreamingResponse:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "AccountID",
            "Account",
            "Currency",
            "Amount",
            "Amount CAD",
            "Timestamp",
            "CategoryID",
            "Category",
            "Receiver",
            "Note",
            "Exclude from report",
            "Exclude from total",
        ]
    )
    with db.connection() as conn:
        rates = load_rate_map(conn)
        rows = conn.execute(
            """
            SELECT
                t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS currency,
                t.amount, t.timestamp, t.category_id, c.name AS category_name,
                t.receiver, t.note, t.exclude_from_report, t.exclude_from_total
            FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            JOIN categories c ON c.id = t.category_id
            ORDER BY t.timestamp ASC, t.id ASC
            """
        ).fetchall()
        for r in rows:
            conv = convert_to_cad_strict(
                float(r["amount"]), str(r["currency"]), str(r["timestamp"]), rates
            )
            writer.writerow(
                [
                    int(r["id"]),
                    int(r["account_id"]),
                    str(r["account_name"]),
                    str(r["currency"]),
                    f"{float(r['amount']):.2f}",
                    f"{conv.amount_cad:.2f}" if conv.amount_cad is not None else "",
                    str(r["timestamp"]),
                    int(r["category_id"]),
                    str(r["category_name"]),
                    str(r["receiver"]),
                    str(r["note"]),
                    "true" if int(r["exclude_from_report"]) else "",
                    "true" if int(r["exclude_from_total"]) else "",
                ]
            )

    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="combien_transactions.csv"'},
    )


@router.get("/export/sqlite")
def export_sqlite_db(db: Database = Depends(get_db)) -> FileResponse:
    if not db.db_path.exists():
        raise HTTPException(status_code=404, detail="Database file not found")
    # Ensure WAL is checkpointed so downloaded file is complete
    with db.connection() as conn:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
    return FileResponse(
        path=str(db.db_path),
        media_type="application/x-sqlite3",
        filename="combien.db",
    )
