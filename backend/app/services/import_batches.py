"""Uncommitted bank CSV import batches.

Parsed rows are stored in ``import_rows`` (never read by balances, budgets or
reports) until the whole batch is committed atomically into ``transactions``.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime

from app.models import (
    ImportBatchOut,
    ImportBatchSummaryOut,
    ImportCommitOut,
    ImportRowOut,
    ImportRowsBulkUpdate,
    ImportRowUpdate,
)
from app.services.bank_csv import BANK_FORMATS, parse_bank_csv

AMOUNT_EPS = 0.005


class ImportNotFound(LookupError):
    pass


def find_duplicate(
    conn: sqlite3.Connection,
    account_id: int,
    date: str,
    description: str,
    amount: float,
    balance: float | None,
) -> int | None:
    """Return the id of a committed transaction imported from an identical CSV line."""
    row = conn.execute(
        """
        SELECT transaction_id FROM transaction_import_sources
        WHERE account_id = ?
          AND src_date = ?
          AND src_description = ?
          AND ABS(src_amount - ?) < ?
          AND (
                (src_balance IS NULL AND ? IS NULL)
             OR ABS(src_balance - ?) < ?
          )
        ORDER BY transaction_id
        LIMIT 1
        """,
        (account_id, date, description, amount, AMOUNT_EPS, balance, balance, AMOUNT_EPS),
    ).fetchone()
    return int(row["transaction_id"]) if row is not None else None


def create_batch(
    conn: sqlite3.Connection,
    *,
    account_id: int,
    data: bytes,
    bank_format: str,
    filename: str,
    default_category_id: int | None,
    now: datetime,
) -> int:
    fmt = BANK_FORMATS.get(bank_format)
    if fmt is None:
        raise ValueError(f"Unknown bank format '{bank_format}'")
    if conn.execute("SELECT 1 FROM accounts WHERE id = ?", (account_id,)).fetchone() is None:
        raise ImportNotFound("Account not found")
    if (
        default_category_id is not None
        and conn.execute("SELECT 1 FROM categories WHERE id = ?", (default_category_id,)).fetchone()
        is None
    ):
        raise ImportNotFound("Category not found")

    parsed = parse_bank_csv(data, fmt)
    if not parsed:
        raise ValueError("The file contains no transactions")

    cur = conn.execute(
        "INSERT INTO import_batches (account_id, bank_format, filename, created_at)"
        " VALUES (?, ?, ?, ?)",
        (account_id, fmt.key, filename, now.strftime("%Y-%m-%d %H:%M:%S")),
    )
    batch_id = int(cur.lastrowid or 0)
    for p in parsed:
        dup = find_duplicate(conn, account_id, p.date, p.description, p.amount, p.balance)
        conn.execute(
            """
            INSERT INTO import_rows (
                batch_id, line_number, src_date, src_description, src_amount, src_balance,
                timestamp, amount, category_id, receiver, note, duplicate_of, include
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
            """,
            (
                batch_id,
                p.line_number,
                p.date,
                p.description,
                p.amount,
                p.balance,
                f"{p.date} 00:00:00",
                p.amount,
                default_category_id,
                p.description,
                dup,
                0 if dup is not None else 1,
            ),
        )
    return batch_id


_SUMMARY_SQL = """
    SELECT
        b.id, b.account_id, a.name AS account_name, b.bank_format, b.filename, b.created_at,
        (SELECT COUNT(*) FROM import_rows r WHERE r.batch_id = b.id) AS row_count,
        (SELECT COUNT(*) FROM import_rows r
            WHERE r.batch_id = b.id AND r.duplicate_of IS NOT NULL) AS duplicate_count
    FROM import_batches b
    JOIN accounts a ON a.id = b.account_id
"""


def _summary(row: sqlite3.Row) -> ImportBatchSummaryOut:
    return ImportBatchSummaryOut(
        id=int(row["id"]),
        account_id=int(row["account_id"]),
        account_name=str(row["account_name"]),
        bank_format=str(row["bank_format"]),
        filename=str(row["filename"]),
        created_at=str(row["created_at"]),
        row_count=int(row["row_count"]),
        duplicate_count=int(row["duplicate_count"]),
    )


def list_batches(conn: sqlite3.Connection) -> list[ImportBatchSummaryOut]:
    rows = conn.execute(_SUMMARY_SQL + " ORDER BY b.id").fetchall()
    return [_summary(r) for r in rows]


def _suggest(conn: sqlite3.Connection, description: str) -> tuple[int | None, str | None]:
    """Category/receiver of the most recent past transaction with the same description."""
    row = conn.execute(
        """
        SELECT t.category_id, t.receiver
        FROM transaction_import_sources s
        JOIN transactions t ON t.id = s.transaction_id
        WHERE s.src_description = ? COLLATE NOCASE
        ORDER BY t.timestamp DESC, t.id DESC
        LIMIT 1
        """,
        (description,),
    ).fetchone()
    if row is None:
        row = conn.execute(
            """
            SELECT category_id, receiver FROM transactions
            WHERE receiver = ? COLLATE NOCASE
            ORDER BY timestamp DESC, id DESC
            LIMIT 1
            """,
            (description,),
        ).fetchone()
    if row is None:
        return None, None
    return int(row["category_id"]), str(row["receiver"]) or None


def get_batch(conn: sqlite3.Connection, batch_id: int) -> ImportBatchOut:
    head = conn.execute(_SUMMARY_SQL + " WHERE b.id = ?", (batch_id,)).fetchone()
    if head is None:
        raise ImportNotFound("Import batch not found")
    rows = conn.execute(
        "SELECT * FROM import_rows WHERE batch_id = ? ORDER BY src_date, line_number, id",
        (batch_id,),
    ).fetchall()
    cache: dict[str, tuple[int | None, str | None]] = {}
    out: list[ImportRowOut] = []
    for r in rows:
        desc = str(r["src_description"])
        key = desc.lower()
        if key not in cache:
            cache[key] = _suggest(conn, desc)
        sug_cat, sug_recv = cache[key]
        out.append(
            ImportRowOut(
                id=int(r["id"]),
                line_number=int(r["line_number"]),
                src_date=str(r["src_date"]),
                src_description=desc,
                src_amount=float(r["src_amount"]),
                src_balance=float(r["src_balance"]) if r["src_balance"] is not None else None,
                timestamp=str(r["timestamp"]),
                amount=float(r["amount"]),
                category_id=int(r["category_id"]) if r["category_id"] is not None else None,
                receiver=str(r["receiver"]),
                note=str(r["note"]),
                include=bool(int(r["include"])),
                duplicate_of=int(r["duplicate_of"]) if r["duplicate_of"] is not None else None,
                suggested_category_id=sug_cat,
                suggested_receiver=sug_recv,
            )
        )
    return ImportBatchOut(**_summary(head).model_dump(), rows=out)


def _check_category(conn: sqlite3.Connection, category_id: int | None) -> None:
    if (
        category_id is not None
        and conn.execute("SELECT 1 FROM categories WHERE id = ?", (category_id,)).fetchone() is None
    ):
        raise ImportNotFound("Category not found")


def update_row(
    conn: sqlite3.Connection, batch_id: int, row_id: int, payload: ImportRowUpdate
) -> None:
    exists = conn.execute(
        "SELECT 1 FROM import_rows WHERE id = ? AND batch_id = ?", (row_id, batch_id)
    ).fetchone()
    if exists is None:
        raise ImportNotFound("Import row not found")
    fields = payload.model_dump(exclude_unset=True)
    if "category_id" in fields:
        _check_category(conn, fields["category_id"])
    for col in ("timestamp", "amount", "receiver", "note"):
        if col in fields and fields[col] is None:
            del fields[col]
    if "include" in fields:
        fields["include"] = 1 if fields["include"] else 0
    if not fields:
        return
    assignments = ", ".join(f"{col} = ?" for col in fields)
    conn.execute(
        f"UPDATE import_rows SET {assignments} WHERE id = ?",  # noqa: S608 - fixed column names
        (*fields.values(), row_id),
    )


def bulk_update_rows(conn: sqlite3.Connection, batch_id: int, payload: ImportRowsBulkUpdate) -> int:
    if conn.execute("SELECT 1 FROM import_batches WHERE id = ?", (batch_id,)).fetchone() is None:
        raise ImportNotFound("Import batch not found")
    fields = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if k != "row_ids"}
    if "category_id" in fields:
        _check_category(conn, fields["category_id"])
    for col in ("receiver", "note"):
        if col in fields and fields[col] is None:
            del fields[col]
    if not fields:
        return 0
    assignments = ", ".join(f"{col} = ?" for col in fields)
    placeholders = ", ".join("?" for _ in payload.row_ids)
    cur = conn.execute(
        f"UPDATE import_rows SET {assignments}"  # noqa: S608 - fixed column names
        f" WHERE batch_id = ? AND id IN ({placeholders})",
        (*fields.values(), batch_id, *payload.row_ids),
    )
    return cur.rowcount


def delete_row(conn: sqlite3.Connection, batch_id: int, row_id: int) -> None:
    cur = conn.execute("DELETE FROM import_rows WHERE id = ? AND batch_id = ?", (row_id, batch_id))
    if cur.rowcount == 0:
        raise ImportNotFound("Import row not found")
    remaining = conn.execute(
        "SELECT COUNT(*) AS n FROM import_rows WHERE batch_id = ?", (batch_id,)
    ).fetchone()
    if int(remaining["n"]) == 0:
        conn.execute("DELETE FROM import_batches WHERE id = ?", (batch_id,))


def delete_batch(conn: sqlite3.Connection, batch_id: int) -> None:
    cur = conn.execute("DELETE FROM import_batches WHERE id = ?", (batch_id,))
    if cur.rowcount == 0:
        raise ImportNotFound("Import batch not found")


def record_import_source(
    conn: sqlite3.Connection, transaction_id: int, account_id: int, row: sqlite3.Row
) -> None:
    conn.execute(
        """
        INSERT INTO transaction_import_sources (
            transaction_id, account_id, src_date, src_description, src_amount, src_balance
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            transaction_id,
            account_id,
            row["src_date"],
            row["src_description"],
            row["src_amount"],
            row["src_balance"],
        ),
    )


def commit_batch(conn: sqlite3.Connection, batch_id: int) -> ImportCommitOut:
    """Move every included row into ``transactions`` and drop the batch.

    Must run inside a single DB transaction (``Database.connection()``) so any
    failure leaves both the batch and the ledger untouched.
    """
    batch = conn.execute(
        "SELECT account_id FROM import_batches WHERE id = ?", (batch_id,)
    ).fetchone()
    if batch is None:
        raise ImportNotFound("Import batch not found")
    account_id = int(batch["account_id"])
    rows = conn.execute(
        "SELECT * FROM import_rows WHERE batch_id = ? ORDER BY src_date, line_number, id",
        (batch_id,),
    ).fetchall()

    to_commit: list[sqlite3.Row] = []
    skipped = 0
    for r in rows:
        if not int(r["include"]):
            skipped += 1
            continue
        # A row not flagged earlier may have become a duplicate since (e.g. an
        # overlapping batch was committed first); skip it. Rows the user chose to
        # keep despite a duplicate flag are committed as-is.
        if r["duplicate_of"] is None and (
            find_duplicate(
                conn,
                account_id,
                str(r["src_date"]),
                str(r["src_description"]),
                float(r["src_amount"]),
                float(r["src_balance"]) if r["src_balance"] is not None else None,
            )
            is not None
        ):
            skipped += 1
            continue
        to_commit.append(r)

    missing = sum(1 for r in to_commit if r["category_id"] is None)
    if missing:
        raise ValueError(f"{missing} row(s) have no category; set one before committing")

    for r in to_commit:
        cur = conn.execute(
            """
            INSERT INTO transactions (
                account_id, amount, timestamp, category_id,
                note, exclude_from_report, exclude_from_total, receiver
            ) VALUES (?, ?, ?, ?, ?, 0, 0, ?)
            """,
            (account_id, r["amount"], r["timestamp"], r["category_id"], r["note"], r["receiver"]),
        )
        record_import_source(conn, int(cur.lastrowid or 0), account_id, r)

    conn.execute("DELETE FROM import_batches WHERE id = ?", (batch_id,))
    return ImportCommitOut(committed_count=len(to_commit), skipped_count=skipped)
