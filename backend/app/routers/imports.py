from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from app.config import AppConfig
from app.db import Database
from app.deps import get_config, get_db
from app.models import (
    BankFormatOut,
    ImportBatchOut,
    ImportBatchSummaryOut,
    ImportCommitOut,
    ImportRowsBulkUpdate,
    ImportRowUpdate,
)
from app.routers.io import read_limited
from app.services import import_batches as svc
from app.services.bank_csv import BANK_FORMATS, DEFAULT_BANK_FORMAT, BankCsvError

router = APIRouter(prefix="/api/imports", tags=["imports"])


def _not_found(exc: svc.ImportNotFound) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc))


@router.get("/formats", response_model=list[BankFormatOut])
def list_formats() -> list[BankFormatOut]:
    return [BankFormatOut(key=f.key, label=f.label) for f in BANK_FORMATS.values()]


@router.get("", response_model=list[ImportBatchSummaryOut])
def list_pending(db: Database = Depends(get_db)) -> list[ImportBatchSummaryOut]:
    with db.connection() as conn:
        return svc.list_batches(conn)


@router.post("", response_model=ImportBatchOut, status_code=status.HTTP_201_CREATED)
async def create_import(
    request: Request,
    file: UploadFile = File(...),
    account_id: int = Form(...),
    bank_format: str = Form(DEFAULT_BANK_FORMAT),
    default_category_id: int | None = Form(None),
    db: Database = Depends(get_db),
    cfg: AppConfig = Depends(get_config),
) -> ImportBatchOut:
    data = await read_limited(file, request)
    try:
        with db.connection() as conn:
            batch_id = svc.create_batch(
                conn,
                account_id=account_id,
                data=data,
                bank_format=bank_format,
                filename=file.filename or "",
                default_category_id=default_category_id,
                now=cfg.now(),
            )
            return svc.get_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc
    except BankCsvError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid CSV: {exc}") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{batch_id}", response_model=ImportBatchOut)
def get_import(batch_id: int, db: Database = Depends(get_db)) -> ImportBatchOut:
    try:
        with db.connection() as conn:
            return svc.get_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc


@router.patch("/{batch_id}/rows/{row_id}", response_model=ImportBatchOut)
def update_import_row(
    batch_id: int, row_id: int, payload: ImportRowUpdate, db: Database = Depends(get_db)
) -> ImportBatchOut:
    try:
        with db.connection() as conn:
            svc.update_row(conn, batch_id, row_id, payload)
            return svc.get_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc


@router.patch("/{batch_id}/rows", response_model=ImportBatchOut)
def bulk_update_import_rows(
    batch_id: int, payload: ImportRowsBulkUpdate, db: Database = Depends(get_db)
) -> ImportBatchOut:
    try:
        with db.connection() as conn:
            svc.bulk_update_rows(conn, batch_id, payload)
            return svc.get_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc


@router.delete("/{batch_id}/rows/{row_id}", status_code=status.HTTP_204_NO_CONTENT)
def discard_import_row(batch_id: int, row_id: int, db: Database = Depends(get_db)) -> None:
    try:
        with db.connection() as conn:
            svc.delete_row(conn, batch_id, row_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc


@router.delete("/{batch_id}", status_code=status.HTTP_204_NO_CONTENT)
def discard_import(batch_id: int, db: Database = Depends(get_db)) -> None:
    try:
        with db.connection() as conn:
            svc.delete_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc


@router.post("/{batch_id}/commit", response_model=ImportCommitOut)
def commit_import(batch_id: int, db: Database = Depends(get_db)) -> ImportCommitOut:
    try:
        with db.connection() as conn:
            return svc.commit_batch(conn, batch_id)
    except svc.ImportNotFound as exc:
        raise _not_found(exc) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
