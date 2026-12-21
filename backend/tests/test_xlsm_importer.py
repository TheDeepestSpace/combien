from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook

from app.db import Database
from app.services.xlsm_importer import import_xlsm, preview_xlsm

TEMPLATE_PATH = Path(__file__).resolve().parents[2] / "home_finance_template.xlsm"


def _build_synthetic_workbook() -> bytes:
    wb = Workbook()
    ws_acct = wb.active
    assert ws_acct is not None
    ws_acct.title = "Accounts"
    ws_acct.append(["ID", "Name", "Currency", "Profile ID"])
    ws_acct.append([1, "Checking", "CAD", "prof-main"])
    ws_acct.append([2, "US Card", "USD", None])
    ws_acct.append(["Total", None, None, None])

    ws_cat = wb.create_sheet("Categories")
    ws_cat.append(["ID", "Name", "Monthly limit"])
    ws_cat.append([8, "Groceries", 800])
    ws_cat.append([53, "Salary", None])

    ws_cur = wb.create_sheet("Currencies")
    ws_cur.append(["DateCurrency", "Date", "Currency", "Price for 1CAD"])
    ws_cur.append(["2026-12-10USD", datetime(2026, 12, 10), "USD", 0.70])

    ws_tx = wb.create_sheet("Transactions")
    ws_tx.append(
        [
            "ID",
            "AccountID",
            "Amount",
            "Amount CAD",
            "Timestamp",
            "CategoryID",
            "Note",
            "Exclude from report",
            "Exclude from total",
            "Receiver",
        ]
    )
    # Includes HH:MM:SS as Excel serial float AND datetime object, plus category name string fallback
    ws_tx.append(
        [1, 1, -45.50, -45.50, datetime(2026, 12, 10, 14, 25, 37), 8, "Weekly shop", "", "", "Metro"]
    )
    ws_tx.append(
        [2, 2, -70.00, -100.00, 46366.75, "Groceries", "US snacks", "true", "", "Trader Joes"]
    )
    # Missing FX rate on 2026-12-11
    ws_tx.append(
        [3, 2, -14.00, None, datetime(2026, 12, 11, 8, 5, 9), 8, "Coffee", "", "true", "Cafe"]
    )

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_preview_and_import_synthetic_with_hms_timestamps(temp_db: Database) -> None:
    raw = _build_synthetic_workbook()
    prev = preview_xlsm(raw)
    assert prev.accounts_count == 2
    assert prev.categories_count == 2
    assert prev.currencies_count == 1
    assert prev.transactions_count == 3
    assert len(prev.missing_fx_rates) == 1
    assert prev.missing_fx_rates[0].date == "2026-12-11"
    assert prev.missing_fx_rates[0].currency == "USD"

    with temp_db.connection() as conn:
        res = import_xlsm(conn, raw, mode="replace", create_placeholders=True)
        assert res.accounts_imported == 2
        assert res.categories_imported == 2
        assert res.currencies_imported == 1
        assert res.transactions_imported == 3

        rows = conn.execute("SELECT * FROM transactions ORDER BY id").fetchall()
        assert str(rows[0]["timestamp"]) == "2026-12-10 14:25:37"
        assert str(rows[1]["timestamp"]).endswith("18:00:00")
        assert int(rows[1]["category_id"]) == 8
        assert int(rows[1]["exclude_from_report"]) == 1
        assert int(rows[2]["exclude_from_total"]) == 1
        assert str(rows[2]["timestamp"]) == "2026-12-11 08:05:09"


def test_import_real_repo_template_xlsm(temp_db: Database) -> None:
    if not TEMPLATE_PATH.exists():
        return
    data = TEMPLATE_PATH.read_bytes()
    prev = preview_xlsm(data)
    assert prev.accounts_count == 2
    assert prev.categories_count == 69
    assert prev.currencies_count == 7
    assert prev.transactions_count == 6
    assert prev.orphan_account_ids == [3]

    with temp_db.connection() as conn:
        res = import_xlsm(conn, data, mode="replace", create_placeholders=True)
        assert res.placeholder_accounts_created == [3]
        assert res.transactions_imported == 6
        acct_cnt = conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0]
        assert acct_cnt == 3
