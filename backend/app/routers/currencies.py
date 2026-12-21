from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from app.db import Database
from app.deps import get_db
from app.models import CurrenciesResponse, ExchangeRateCreate, ExchangeRateOut
from app.services.fx import list_missing_exchange_rates

router = APIRouter(prefix="/api/currencies", tags=["currencies"])


@router.get("", response_model=CurrenciesResponse)
def list_currencies(db: Database = Depends(get_db)) -> CurrenciesResponse:
    with db.connection() as conn:
        rows = conn.execute(
            """
            SELECT date, UPPER(currency) AS currency, price_for_1_cad
            FROM exchange_rates
            ORDER BY date DESC, currency ASC
            """
        ).fetchall()
        rates = [
            ExchangeRateOut(
                date_currency=f"{r['date']}{r['currency']}",
                date=str(r["date"]),
                currency=str(r["currency"]),
                price_for_1_cad=float(r["price_for_1_cad"]),
            )
            for r in rows
        ]
        missing = list_missing_exchange_rates(conn)
        return CurrenciesResponse(rates=rates, missing_rates=missing)


@router.put("", response_model=ExchangeRateOut, status_code=status.HTTP_200_OK)
def upsert_currency_rate(
    payload: ExchangeRateCreate, db: Database = Depends(get_db)
) -> ExchangeRateOut:
    with db.connection() as conn:
        conn.execute(
            """
            INSERT INTO exchange_rates (date, currency, price_for_1_cad)
            VALUES (?, ?, ?)
            ON CONFLICT(date, currency) DO UPDATE SET price_for_1_cad = excluded.price_for_1_cad
            """,
            (payload.date, payload.currency, payload.price_for_1_cad),
        )
        return ExchangeRateOut(
            date_currency=f"{payload.date}{payload.currency}",
            date=payload.date,
            currency=payload.currency,
            price_for_1_cad=payload.price_for_1_cad,
        )


@router.delete("/{rate_date}/{currency}", status_code=status.HTTP_204_NO_CONTENT)
def delete_currency_rate(
    rate_date: str, currency: str, db: Database = Depends(get_db)
) -> None:
    curr = currency.strip().upper()
    with db.connection() as conn:
        cur = conn.execute(
            "DELETE FROM exchange_rates WHERE date = ? AND UPPER(currency) = ?",
            (rate_date, curr),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Exchange rate not found")
