from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import Database
from app.deps import get_db
from app.models import (
    TransactionCreate,
    TransactionOut,
    TransactionsPageOut,
    TransactionUpdate,
    TransferCreate,
)
from app.services.fx import RateMap, convert_to_cad_strict, load_rate_map

router = APIRouter(prefix="/api/transactions", tags=["transactions"])


def _row_to_tx_out(row: sqlite3.Row, rates: RateMap) -> TransactionOut:
    amount = float(row["amount"])
    currency = str(row["account_currency"])
    ts = str(row["timestamp"])
    conv = convert_to_cad_strict(amount, currency, ts, rates)
    return TransactionOut(
        id=int(row["id"]),
        account_id=int(row["account_id"]),
        account_name=str(row["account_name"]),
        account_currency=currency,
        amount=round(amount, 2),
        amount_cad=round(conv.amount_cad, 2) if conv.amount_cad is not None else None,
        missing_fx=conv.amount_cad is None,
        timestamp=ts,
        category_id=int(row["category_id"]),
        category_name=str(row["category_name"]),
        note=str(row["note"]),
        exclude_from_report=bool(int(row["exclude_from_report"])),
        exclude_from_total=bool(int(row["exclude_from_total"])),
        receiver=str(row["receiver"]),
    )


def _fetch_one(conn: sqlite3.Connection, tx_id: int, rates: RateMap) -> TransactionOut:
    row = conn.execute(
        """
        SELECT
            t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS account_currency,
            t.amount, t.timestamp, t.category_id, c.name AS category_name,
            t.note, t.exclude_from_report, t.exclude_from_total, t.receiver
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        JOIN categories c ON c.id = t.category_id
        WHERE t.id = ?
        """,
        (tx_id,),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return _row_to_tx_out(row, rates)


@router.get("", response_model=TransactionsPageOut)
def list_transactions(
    db: Database = Depends(get_db),
    account_id: int | None = None,
    category_id: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    search: str | None = None,
    only_missing_fx: bool = False,
    limit: int = Query(default=200, ge=1, le=2000),
    offset: int = Query(default=0, ge=0),
) -> TransactionsPageOut:
    where: list[str] = []
    params: list[Any] = []

    if account_id is not None:
        where.append("t.account_id = ?")
        params.append(account_id)
    if category_id is not None:
        where.append("t.category_id = ?")
        params.append(category_id)
    if date_from:
        where.append("substr(t.timestamp, 1, 10) >= ?")
        params.append(date_from)
    if date_to:
        where.append("substr(t.timestamp, 1, 10) <= ?")
        params.append(date_to)
    if search:
        like = f"%{search.strip()}%"
        where.append(
            "(t.note LIKE ? OR t.receiver LIKE ? OR c.name LIKE ? OR a.name LIKE ?)"
        )
        params.extend([like, like, like, like])
    if only_missing_fx:
        where.append(
            """
            UPPER(a.currency) != 'CAD' AND NOT EXISTS (
                SELECT 1 FROM exchange_rates er
                WHERE er.date = substr(t.timestamp, 1, 10)
                  AND UPPER(er.currency) = UPPER(a.currency)
            )
            """
        )

    where_sql = f"WHERE {' AND '.join(where)}" if where else ""

    with db.connection() as conn:
        rates = load_rate_map(conn)
        cnt_row = conn.execute(
            f"""
            SELECT COUNT(*) AS cnt
            FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            JOIN categories c ON c.id = t.category_id
            {where_sql}
            """,
            params,
        ).fetchone()
        total_count = int(cnt_row["cnt"]) if cnt_row else 0

        rows = conn.execute(
            f"""
            SELECT
                t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS account_currency,
                t.amount, t.timestamp, t.category_id, c.name AS category_name,
                t.note, t.exclude_from_report, t.exclude_from_total, t.receiver
            FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            JOIN categories c ON c.id = t.category_id
            {where_sql}
            ORDER BY t.timestamp DESC, t.id DESC
            LIMIT ? OFFSET ?
            """,
            [*params, limit, offset],
        ).fetchall()

        return TransactionsPageOut(
            items=[_row_to_tx_out(r, rates) for r in rows],
            total_count=total_count,
            limit=limit,
            offset=offset,
        )


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate, db: Database = Depends(get_db)
) -> TransactionOut:
    with db.connection() as conn:
        try:
            cur = conn.execute(
                """
                INSERT INTO transactions (
                    account_id, amount, timestamp, category_id,
                    note, exclude_from_report, exclude_from_total, receiver
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload.account_id,
                    payload.amount,
                    payload.timestamp,
                    payload.category_id,
                    payload.note,
                    1 if payload.exclude_from_report else 0,
                    1 if payload.exclude_from_total else 0,
                    payload.receiver,
                ),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=400, detail="Invalid account_id or category_id"
            ) from exc
        rates = load_rate_map(conn)
        return _fetch_one(conn, int(cur.lastrowid or 0), rates)


@router.post("/transfer", response_model=list[TransactionOut], status_code=status.HTTP_201_CREATED)
def create_transfer(
    payload: TransferCreate, db: Database = Depends(get_db)
) -> list[TransactionOut]:
    if payload.from_account_id == payload.to_account_id:
        raise HTTPException(status_code=400, detail="Source and destination accounts must differ")
    with db.connection() as conn:
        from_acct = conn.execute(
            "SELECT name FROM accounts WHERE id = ?", (payload.from_account_id,)
        ).fetchone()
        to_acct = conn.execute(
            "SELECT name FROM accounts WHERE id = ?", (payload.to_account_id,)
        ).fetchone()
        if from_acct is None or to_acct is None:
            raise HTTPException(status_code=404, detail="Account not found")

        note_out = payload.note or f"Transferred to {to_acct['name']}"
        note_in = payload.note or f"Received from {from_acct['name']}"
        excl = 1 if payload.exclude_from_report else 0

        try:
            cur1 = conn.execute(
                """
                INSERT INTO transactions (
                    account_id, amount, timestamp, category_id,
                    note, exclude_from_report, exclude_from_total, receiver
                ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (
                    payload.from_account_id,
                    -abs(payload.from_amount),
                    payload.timestamp,
                    payload.category_id,
                    note_out,
                    excl,
                    str(to_acct["name"]),
                ),
            )
            cur2 = conn.execute(
                """
                INSERT INTO transactions (
                    account_id, amount, timestamp, category_id,
                    note, exclude_from_report, exclude_from_total, receiver
                ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (
                    payload.to_account_id,
                    abs(payload.to_amount),
                    payload.timestamp,
                    payload.category_id,
                    note_in,
                    excl,
                    str(from_acct["name"]),
                ),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=400, detail="Invalid category_id") from exc

        rates = load_rate_map(conn)
        return [
            _fetch_one(conn, int(cur1.lastrowid or 0), rates),
            _fetch_one(conn, int(cur2.lastrowid or 0), rates),
        ]


@router.patch("/{tx_id}", response_model=TransactionOut)
def update_transaction(
    tx_id: int, payload: TransactionUpdate, db: Database = Depends(get_db)
) -> TransactionOut:
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Transaction not found")

        new_account = payload.account_id if payload.account_id is not None else int(row["account_id"])
        new_amount = payload.amount if payload.amount is not None else float(row["amount"])
        new_ts = payload.timestamp if payload.timestamp is not None else str(row["timestamp"])
        new_cat = payload.category_id if payload.category_id is not None else int(row["category_id"])
        new_note = payload.note if payload.note is not None else str(row["note"])
        new_excl_rep = (
            (1 if payload.exclude_from_report else 0)
            if payload.exclude_from_report is not None
            else int(row["exclude_from_report"])
        )
        new_excl_tot = (
            (1 if payload.exclude_from_total else 0)
            if payload.exclude_from_total is not None
            else int(row["exclude_from_total"])
        )
        new_receiver = payload.receiver if payload.receiver is not None else str(row["receiver"])

        try:
            conn.execute(
                """
                UPDATE transactions
                SET account_id = ?, amount = ?, timestamp = ?, category_id = ?,
                    note = ?, exclude_from_report = ?, exclude_from_total = ?, receiver = ?
                WHERE id = ?
                """,
                (
                    new_account,
                    new_amount,
                    new_ts,
                    new_cat,
                    new_note,
                    new_excl_rep,
                    new_excl_tot,
                    new_receiver,
                    tx_id,
                ),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=400, detail="Invalid account_id or category_id"
            ) from exc

        rates = load_rate_map(conn)
        return _fetch_one(conn, tx_id, rates)


@router.delete("/{tx_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(tx_id: int, db: Database = Depends(get_db)) -> None:
    with db.connection() as conn:
        cur = conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Transaction not found")
