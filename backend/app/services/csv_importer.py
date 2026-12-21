from __future__ import annotations

import csv
import io
import sqlite3
from datetime import datetime

from app.models import CsvColumnMapping, CsvImportResultOut, CsvPreviewOut


def _detect_delimiter(text: str) -> str:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        return dialect.delimiter
    except csv.Error:
        return ","


def _parse_csv_date(raw: str, explicit_fmt: str) -> str:
    s = raw.strip()
    if explicit_fmt:
        dt = datetime.strptime(s, explicit_fmt)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d",
        "%m/%d/%Y %H:%M:%S",
        "%m/%d/%Y",
        "%d/%m/%Y",
        "%Y/%m/%d",
    ):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    raise ValueError(f"Unrecognized date format: '{s}'")


def preview_csv(data: bytes) -> CsvPreviewOut:
    text = data.decode("utf-8-sig", errors="replace")
    delim = _detect_delimiter(text)
    reader = csv.DictReader(io.StringIO(text), delimiter=delim)
    headers = [h.strip() for h in (reader.fieldnames or []) if h is not None]
    sample_rows: list[dict[str, str]] = []
    total = 0
    for row in reader:
        total += 1
        if len(sample_rows) < 10:
            sample_rows.append(
                {k.strip(): (v.strip() if v is not None else "") for k, v in row.items() if k}
            )
    return CsvPreviewOut(
        headers=headers,
        total_rows=total,
        sample_rows=sample_rows,
        detected_delimiter=delim,
    )


def import_csv(
    conn: sqlite3.Connection,
    data: bytes,
    mapping: CsvColumnMapping,
) -> CsvImportResultOut:
    text = data.decode("utf-8-sig", errors="replace")
    delim = _detect_delimiter(text)
    reader = csv.DictReader(io.StringIO(text), delimiter=delim)

    cat_by_name = {
        str(r["name"]).strip().lower(): int(r["id"])
        for r in conn.execute("SELECT id, name FROM categories").fetchall()
    }

    imported = 0
    skipped = 0
    errors: list[str] = []

    for row_num, raw_row in enumerate(reader, start=2):
        row = {k.strip(): (v.strip() if v is not None else "") for k, v in raw_row.items() if k}
        date_str = row.get(mapping.date_column, "")
        amt_str = row.get(mapping.amount_column, "")
        if not date_str and not amt_str:
            continue
        try:
            ts = _parse_csv_date(date_str, mapping.date_format)
            cleaned_amt = amt_str.replace("$", "").replace(",", "").replace(" ", "")
            amount = float(cleaned_amt)
            if mapping.invert_sign:
                amount = -amount
        except ValueError as exc:
            errors.append(f"Row {row_num}: {exc}")
            continue

        receiver = row.get(mapping.receiver_column, "") if mapping.receiver_column else ""
        note = row.get(mapping.note_column, "") if mapping.note_column else ""
        cid = mapping.default_category_id
        if mapping.category_column:
            cat_val = row.get(mapping.category_column, "").strip().lower()
            if cat_val in cat_by_name:
                cid = cat_by_name[cat_val]

        if mapping.skip_duplicates:
            dup = conn.execute(
                """
                SELECT id FROM transactions
                WHERE account_id = ?
                  AND ABS(amount - ?) < 0.005
                  AND substr(timestamp, 1, 10) = ?
                  AND receiver = ?
                  AND note = ?
                LIMIT 1
                """,
                (mapping.default_account_id, amount, ts[:10], receiver, note),
            ).fetchone()
            if dup is not None:
                skipped += 1
                continue

        conn.execute(
            """
            INSERT INTO transactions (
                account_id, amount, timestamp, category_id,
                note, exclude_from_report, exclude_from_total, receiver
            ) VALUES (?, ?, ?, ?, ?, 0, 0, ?)
            """,
            (mapping.default_account_id, amount, ts, cid, note, receiver),
        )
        imported += 1

    return CsvImportResultOut(
        imported_count=imported,
        skipped_duplicates=skipped,
        error_rows=errors,
    )
