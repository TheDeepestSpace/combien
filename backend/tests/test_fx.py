from __future__ import annotations

from app.db import Database
from app.services.fx import convert_to_cad_strict, list_missing_exchange_rates


def test_cad_currency_passes_through() -> None:
    res = convert_to_cad_strict(-72.79, "CAD", "2026-12-20 14:30:05", {})
    assert res.amount_cad == -72.79
    assert res.missing_date is None
    assert res.missing_currency is None


def test_strict_day_match_converts_using_price_for_1_cad() -> None:
    rates = {("2025-11-28", "USD"): 0.71}
    res = convert_to_cad_strict(-71.0, "usd", "2025-11-28 09:15:42", rates)
    assert res.amount_cad is not None
    assert round(res.amount_cad, 2) == -100.0
    assert res.missing_date is None


def test_strict_day_match_does_not_fallback_to_prior_date() -> None:
    rates = {("2025-11-28", "USD"): 0.71}
    res = convert_to_cad_strict(-50.0, "USD", "2025-11-29 10:00:00", rates)
    assert res.amount_cad is None
    assert res.missing_date == "2025-11-29"
    assert res.missing_currency == "USD"


def test_list_missing_exchange_rates_groups_by_day_and_currency(temp_db: Database) -> None:
    with temp_db.connection() as conn:
        conn.execute("INSERT INTO accounts (id, name, currency) VALUES (1, 'US Bank', 'USD')")
        conn.execute("INSERT INTO categories (id, name) VALUES (1, 'Groceries')")
        conn.execute("INSERT INTO exchange_rates VALUES ('2026-12-01', 'USD', 0.72)")
        conn.execute(
            """
            INSERT INTO transactions (account_id, amount, timestamp, category_id)
            VALUES
                (1, -10.0, '2026-12-01 08:00:00', 1),
                (1, -20.0, '2026-12-02 09:00:00', 1),
                (1, -30.0, '2026-12-02 18:30:12', 1)
            """
        )
        missing = list_missing_exchange_rates(conn)
        assert len(missing) == 1
        assert missing[0].date == "2026-12-02"
        assert missing[0].currency == "USD"
        assert missing[0].transaction_count == 2
