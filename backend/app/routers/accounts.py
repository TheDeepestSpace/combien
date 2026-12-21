from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import Database
from app.deps import get_db
from app.models import AccountCreate, AccountOut, AccountsSummaryOut, AccountUpdate
from app.services.analytics import compute_accounts_summary

router = APIRouter(prefix="/api/accounts", tags=["accounts"])


@router.get("", response_model=AccountsSummaryOut)
def list_accounts(db: Database = Depends(get_db)) -> AccountsSummaryOut:
    with db.connection() as conn:
        return compute_accounts_summary(conn)


@router.post("", response_model=AccountOut, status_code=status.HTTP_201_CREATED)
def create_account(payload: AccountCreate, db: Database = Depends(get_db)) -> AccountOut:
    with db.connection() as conn:
        cur = conn.execute(
            "INSERT INTO accounts (name, currency, profile_id) VALUES (?, ?, ?)",
            (payload.name, payload.currency, payload.profile_id),
        )
        new_id = int(cur.lastrowid or 0)
        summary = compute_accounts_summary(conn)
        for acct in summary.accounts:
            if acct.id == new_id:
                return acct
    raise HTTPException(status_code=500, detail="Failed to retrieve created account")


@router.patch("/{account_id}", response_model=AccountOut)
def update_account(
    account_id: int, payload: AccountUpdate, db: Database = Depends(get_db)
) -> AccountOut:
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM accounts WHERE id = ?", (account_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Account not found")

        new_name = payload.name if payload.name is not None else str(row["name"])
        new_currency = payload.currency if payload.currency is not None else str(row["currency"])
        fields_set = payload.model_fields_set
        new_profile = payload.profile_id if "profile_id" in fields_set else row["profile_id"]

        conn.execute(
            "UPDATE accounts SET name = ?, currency = ?, profile_id = ? WHERE id = ?",
            (new_name, new_currency, new_profile, account_id),
        )
        summary = compute_accounts_summary(conn)
        for acct in summary.accounts:
            if acct.id == account_id:
                return acct
    raise HTTPException(status_code=404, detail="Account not found")


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(account_id: int, db: Database = Depends(get_db)) -> None:
    with db.connection() as conn:
        try:
            cur = conn.execute("DELETE FROM accounts WHERE id = ?", (account_id,))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=409,
                detail="Cannot delete account with existing transactions",
            ) from exc
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Account not found")
