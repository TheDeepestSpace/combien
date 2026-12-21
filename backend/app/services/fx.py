from __future__ import annotations

import sqlite3
from dataclasses import dataclass

from app.db import BASE_CURRENCY
from app.models import MissingExchangeRate


@dataclass(frozen=True)
class FxConversionResult:
    amount_cad: float | None
    missing_date: str | None
    missing_currency: str | None


RateMap = dict[tuple[str, str], float]


def load_rate_map(conn: sqlite3.Connection) -> RateMap:
    rows = conn.execute(
        "SELECT date, UPPER(currency) AS currency, price_for_1_cad FROM exchange_rates"
    ).fetchall()
    return {(str(r["date"]), str(r["currency"])): float(r["price_for_1_cad"]) for r in rows}


def convert_to_cad_strict(
    amount: float,
    currency: str,
    timestamp: str,
    rates: RateMap,
) -> FxConversionResult:
    """Strict day-match CAD conversion matching Excel's ToCAD VBA UDF.

    If currency is CAD, returns amount directly.
    Otherwise looks up exact (YYYY-MM-DD, CURRENCY) in exchange_rates and computes amount / rate.
    """
    curr = currency.strip().upper()
    if curr == BASE_CURRENCY:
        return FxConversionResult(amount_cad=amount, missing_date=None, missing_currency=None)

    day = timestamp[:10]
    rate = rates.get((day, curr))
    if rate is None or rate <= 0:
        return FxConversionResult(amount_cad=None, missing_date=day, missing_currency=curr)
    return FxConversionResult(
        amount_cad=amount / rate,
        missing_date=None,
        missing_currency=None,
    )


def list_missing_exchange_rates(conn: sqlite3.Connection) -> list[MissingExchangeRate]:
    rows = conn.execute(
        """
        SELECT
            substr(t.timestamp, 1, 10) AS tx_date,
            UPPER(a.currency) AS currency,
            COUNT(*) AS tx_count
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        LEFT JOIN exchange_rates er
            ON er.date = substr(t.timestamp, 1, 10)
            AND UPPER(er.currency) = UPPER(a.currency)
        WHERE UPPER(a.currency) != ?
          AND er.price_for_1_cad IS NULL
        GROUP BY tx_date, UPPER(a.currency)
        ORDER BY tx_date DESC, currency ASC
        """,
        (BASE_CURRENCY,),
    ).fetchall()
    return [
        MissingExchangeRate(
            date=str(r["tx_date"]),
            currency=str(r["currency"]),
            transaction_count=int(r["tx_count"]),
        )
        for r in rows
    ]
