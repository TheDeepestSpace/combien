from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, HTTPException, status

from app.config import AppConfig
from app.db import Database
from app.deps import get_config, get_db
from app.models import CategoryCreate, CategoryOut, CategoryUpdate
from app.services.fx import convert_to_cad_strict, load_rate_map

router = APIRouter(prefix="/api/categories", tags=["categories"])


@router.get("", response_model=list[CategoryOut])
def list_categories(
    db: Database = Depends(get_db),
    cfg: AppConfig = Depends(get_config),
) -> list[CategoryOut]:
    today = cfg.today()
    month_prefix = today.strftime("%Y-%m")
    with db.connection() as conn:
        rates = load_rate_map(conn)
        cats = conn.execute(
            "SELECT id, name, monthly_limit FROM categories ORDER BY LOWER(name) ASC"
        ).fetchall()
        counts = {
            int(r["category_id"]): int(r["cnt"])
            for r in conn.execute(
                "SELECT category_id, COUNT(*) AS cnt FROM transactions GROUP BY category_id"
            ).fetchall()
        }
        month_tx = conn.execute(
            """
            SELECT t.category_id, t.amount, t.timestamp, UPPER(a.currency) AS currency
            FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            WHERE t.exclude_from_report = 0
              AND substr(t.timestamp, 1, 7) = ?
            """,
            (month_prefix,),
        ).fetchall()

        month_net: dict[int, float] = {}
        for tx in month_tx:
            conv = convert_to_cad_strict(
                float(tx["amount"]), str(tx["currency"]), str(tx["timestamp"]), rates
            )
            if conv.amount_cad is None:
                continue
            cid = int(tx["category_id"])
            month_net[cid] = month_net.get(cid, 0.0) + conv.amount_cad

        out: list[CategoryOut] = []
        for c in cats:
            cid = int(c["id"])
            net = month_net.get(cid, 0.0)
            spent = round(-net, 2) if net < 0 else 0.0
            out.append(
                CategoryOut(
                    id=cid,
                    name=str(c["name"]),
                    monthly_limit=float(c["monthly_limit"])
                    if c["monthly_limit"] is not None
                    else None,
                    current_month_spent_cad=spent,
                    transaction_count=counts.get(cid, 0),
                )
            )
        return out


@router.post("", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(payload: CategoryCreate, db: Database = Depends(get_db)) -> CategoryOut:
    with db.connection() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO categories (name, monthly_limit) VALUES (?, ?)",
                (payload.name, payload.monthly_limit),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=409, detail=f"Category '{payload.name}' already exists"
            ) from exc
        new_id = int(cur.lastrowid or 0)
        return CategoryOut(
            id=new_id,
            name=payload.name,
            monthly_limit=payload.monthly_limit,
            current_month_spent_cad=0.0,
            transaction_count=0,
        )


@router.patch("/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: int,
    payload: CategoryUpdate,
    db: Database = Depends(get_db),
) -> CategoryOut:
    with db.connection() as conn:
        row = conn.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Category not found")

        new_name = payload.name if payload.name is not None else str(row["name"])
        if payload.clear_monthly_limit:
            new_limit: float | None = None
        elif "monthly_limit" in payload.model_fields_set:
            new_limit = payload.monthly_limit
        else:
            new_limit = float(row["monthly_limit"]) if row["monthly_limit"] is not None else None

        try:
            conn.execute(
                "UPDATE categories SET name = ?, monthly_limit = ? WHERE id = ?",
                (new_name, new_limit, category_id),
            )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=409, detail=f"Category '{new_name}' already exists"
            ) from exc

        cnt_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ?", (category_id,)
        ).fetchone()
        return CategoryOut(
            id=category_id,
            name=new_name,
            monthly_limit=new_limit,
            current_month_spent_cad=0.0,
            transaction_count=int(cnt_row["cnt"]) if cnt_row else 0,
        )


@router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_category(category_id: int, db: Database = Depends(get_db)) -> None:
    with db.connection() as conn:
        try:
            cur = conn.execute("DELETE FROM categories WHERE id = ?", (category_id,))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(
                status_code=409, detail="Cannot delete category with existing transactions"
            ) from exc
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Category not found")
