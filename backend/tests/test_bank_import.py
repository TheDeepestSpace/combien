from __future__ import annotations

import sqlite3
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.services import import_batches
from app.services.bank_csv import BANK_FORMATS, BankCsvError, parse_bank_csv

FMT = BANK_FORMATS["out_in_balance"]

STATEMENT = (
    b'"2026-12-01","GROCERY MART #12","64.20","","1935.80"\n'
    b'"2026-12-02","PAYROLL, ACME INC","","2,500.00","4435.80"\n'
    b'"2026-12-03","COFFEE ""BEAN"" CO","5.75","","4430.05"\n'
)
OVERLAP = (
    b'"2026-12-03","COFFEE ""BEAN"" CO","5.75","","4430.05"\n'
    b'"2026-12-04","GROCERY MART #12","30.00","","4400.05"\n'
)


# --- Parser ---


def test_parser_sign_handling_and_quoting() -> None:
    rows = parse_bank_csv(STATEMENT, FMT)
    assert [r.amount for r in rows] == [-64.20, 2500.00, -5.75]
    assert [r.date for r in rows] == ["2026-12-01", "2026-12-02", "2026-12-03"]
    # Quoted commas and escaped quotes survive
    assert rows[1].description == "PAYROLL, ACME INC"
    assert rows[2].description == 'COFFEE "BEAN" CO'
    assert rows[0].balance == 1935.80
    assert [r.line_number for r in rows] == [1, 2, 3]


def test_parser_skips_blank_lines_and_handles_bom() -> None:
    data = b'\xef\xbb\xbf"2026-12-01","A","1.00","","9.00"\n\n"2026-12-02","B","","2.00","11.00"\n'
    rows = parse_bank_csv(data, FMT)
    assert [(r.description, r.amount) for r in rows] == [("A", -1.0), ("B", 2.0)]


def test_parser_reports_bad_lines() -> None:
    data = (
        b'"12/01/2026","A","1.00","","9.00"\n'
        b'"2026-12-02","B","","",""\n'
        b'"2026-12-03","C","x","","1"\n'
        b'"2026-12-04","D"\n'
    )
    with pytest.raises(BankCsvError) as ei:
        parse_bank_csv(data, FMT)
    errs = ei.value.errors
    assert len(errs) == 4
    assert errs[0].startswith("Line 1: invalid date")
    assert "both money out and money in are empty" in errs[1]
    assert "invalid amount" in errs[2]
    assert "expected 5 columns" in errs[3]


# --- API flow ---


def _setup(client: TestClient) -> tuple[int, int, int]:
    acct = client.post("/api/accounts", json={"name": "Chequing", "currency": "CAD"}).json()["id"]
    groceries = client.post(
        "/api/categories", json={"name": "Groceries", "monthly_limit": 500}
    ).json()["id"]
    salary = client.post("/api/categories", json={"name": "Salary"}).json()["id"]
    return acct, groceries, salary


def _upload(client: TestClient, account_id: int, data: bytes, **extra: Any) -> Any:
    return client.post(
        "/api/imports",
        data={"account_id": str(account_id), **{k: str(v) for k, v in extra.items()}},
        files={"file": ("statement.csv", data, "text/csv")},
    )


def test_upload_creates_uncommitted_batch_excluded_from_reports(client: TestClient) -> None:
    acct, groceries, _ = _setup(client)
    res = _upload(client, acct, STATEMENT)
    assert res.status_code == 201, res.text
    batch = res.json()
    assert batch["row_count"] == 3
    assert batch["filename"] == "statement.csv"
    first = batch["rows"][0]
    assert first["receiver"] == "GROCERY MART #12"  # prefilled from description
    assert first["category_id"] is None
    assert first["include"] is True

    # Pending rows touch nothing in the ledger, balances, budgets or reports
    assert client.get("/api/transactions").json()["total_count"] == 0
    accts = client.get("/api/accounts").json()
    assert accts["accounts"][0]["running_total"] == 0
    dash = client.get("/api/dashboard").json()
    assert dash["weekly_transactions"] == []
    assert dash["this_month"]["total_spending"] == 0
    assert dash["this_month"]["total_income"] == 0
    cats = {c["id"]: c for c in client.get("/api/categories").json()}
    assert cats[groceries]["transaction_count"] == 0
    assert "GROCERY" not in client.get("/api/io/export/csv").text


def test_resume_edit_and_commit(client: TestClient) -> None:
    acct, groceries, salary = _setup(client)
    batch = _upload(client, acct, STATEMENT, default_category_id=groceries).json()
    bid = batch["id"]
    payroll = batch["rows"][1]

    # Resume: batch listed as pending and edits persist across fetches
    pending = client.get("/api/imports").json()
    assert [(p["id"], p["row_count"]) for p in pending] == [(bid, 3)]

    upd = client.patch(
        f"/api/imports/{bid}/rows/{payroll['id']}",
        json={
            "category_id": salary,
            "receiver": "Acme",
            "note": "Dec pay",
            "timestamp": "2026-12-02 09:30:00",
            "amount": 2400,
        },
    )
    assert upd.status_code == 200, upd.text
    again = client.get(f"/api/imports/{bid}").json()
    row = next(r for r in again["rows"] if r["id"] == payroll["id"])
    assert (row["category_id"], row["receiver"], row["note"], row["timestamp"], row["amount"]) == (
        salary,
        "Acme",
        "Dec pay",
        "2026-12-02 09:30:00",
        2400,
    )

    # Discard a single row
    coffee = batch["rows"][2]
    assert client.delete(f"/api/imports/{bid}/rows/{coffee['id']}").status_code == 204

    res = client.post(f"/api/imports/{bid}/commit")
    assert res.status_code == 200, res.text
    assert res.json() == {"committed_count": 2, "skipped_count": 0}
    assert client.get("/api/imports").json() == []
    assert client.get(f"/api/imports/{bid}").status_code == 404

    txs = client.get("/api/transactions").json()["items"]
    by_amount = {t["amount"]: t for t in txs}
    assert set(by_amount) == {-64.2, 2400.0}
    assert by_amount[2400.0]["receiver"] == "Acme"
    assert by_amount[2400.0]["category_id"] == salary
    assert by_amount[-64.2]["category_id"] == groceries


def test_commit_requires_category(client: TestClient) -> None:
    acct, _, _ = _setup(client)
    bid = _upload(client, acct, STATEMENT).json()["id"]
    res = client.post(f"/api/imports/{bid}/commit")
    assert res.status_code == 400
    assert "3 row(s) have no category" in res.json()["detail"]
    assert client.get("/api/transactions").json()["total_count"] == 0
    assert len(client.get(f"/api/imports/{bid}").json()["rows"]) == 3


def test_bulk_apply_and_suggestions(client: TestClient) -> None:
    acct, groceries, salary = _setup(client)
    batch = _upload(client, acct, STATEMENT, default_category_id=salary).json()
    bid = batch["id"]
    grocery_ids = [r["id"] for r in batch["rows"] if r["src_description"] == "GROCERY MART #12"]
    res = client.patch(
        f"/api/imports/{bid}/rows",
        json={"row_ids": grocery_ids, "category_id": groceries, "receiver": "Grocery Mart"},
    )
    assert res.status_code == 200, res.text
    assert client.post(f"/api/imports/{bid}/commit").status_code == 200

    # The next statement gets suggestions from past same-description transactions
    nxt = _upload(client, acct, OVERLAP).json()
    new_grocery = next(r for r in nxt["rows"] if r["src_date"] == "2026-12-04")
    assert new_grocery["suggested_category_id"] == groceries
    assert new_grocery["suggested_receiver"] == "Grocery Mart"
    assert new_grocery["category_id"] is None  # suggestions are never auto-applied


def test_overlapping_csv_flags_duplicates(client: TestClient) -> None:
    acct, groceries, _ = _setup(client)
    first = _upload(client, acct, STATEMENT, default_category_id=groceries).json()
    # Edits to the committed copy must not defeat dedupe (matched on raw file values)
    coffee = first["rows"][2]
    client.patch(
        f"/api/imports/{first['id']}/rows/{coffee['id']}",
        json={"receiver": "Bean Co", "amount": -6.0},
    )
    assert client.post(f"/api/imports/{first['id']}/commit").status_code == 200

    second = _upload(client, acct, OVERLAP, default_category_id=groceries).json()
    assert second["duplicate_count"] == 1
    dup = next(r for r in second["rows"] if r["src_date"] == "2026-12-03")
    assert dup["duplicate_of"] is not None
    assert dup["include"] is False
    res = client.post(f"/api/imports/{second['id']}/commit").json()
    assert res == {"committed_count": 1, "skipped_count": 1}
    assert client.get("/api/transactions").json()["total_count"] == 4

    # Same file into a different account is not a duplicate
    other = client.post("/api/accounts", json={"name": "Visa", "currency": "CAD"}).json()["id"]
    assert _upload(client, other, OVERLAP).json()["duplicate_count"] == 0


def test_duplicate_can_be_force_included(client: TestClient) -> None:
    acct, groceries, _ = _setup(client)
    b1 = _upload(client, acct, OVERLAP, default_category_id=groceries).json()
    client.post(f"/api/imports/{b1['id']}/commit")
    b2 = _upload(client, acct, OVERLAP, default_category_id=groceries).json()
    assert b2["duplicate_count"] == 2
    rid = b2["rows"][0]["id"]
    client.patch(f"/api/imports/{b2['id']}/rows/{rid}", json={"include": True})
    assert client.post(f"/api/imports/{b2['id']}/commit").json() == {
        "committed_count": 1,
        "skipped_count": 1,
    }


def test_two_pending_overlapping_batches_dont_double_commit(client: TestClient) -> None:
    acct, groceries, _ = _setup(client)
    b1 = _upload(client, acct, STATEMENT, default_category_id=groceries).json()
    b2 = _upload(client, acct, OVERLAP, default_category_id=groceries).json()
    assert b2["duplicate_count"] == 0  # nothing committed yet
    client.post(f"/api/imports/{b1['id']}/commit")
    assert client.post(f"/api/imports/{b2['id']}/commit").json() == {
        "committed_count": 1,
        "skipped_count": 1,
    }
    assert client.get("/api/transactions").json()["total_count"] == 4


def test_discard_whole_batch(client: TestClient) -> None:
    acct, _, _ = _setup(client)
    bid = _upload(client, acct, STATEMENT).json()["id"]
    assert client.delete(f"/api/imports/{bid}").status_code == 204
    assert client.get("/api/imports").json() == []
    assert client.get("/api/transactions").json()["total_count"] == 0


def test_commit_is_atomic(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    acct, groceries, _ = _setup(client)
    bid = _upload(client, acct, STATEMENT, default_category_id=groceries).json()["id"]

    real = import_batches.record_import_source
    calls = {"n": 0}

    def flaky(conn: sqlite3.Connection, tx_id: int, account_id: int, row: sqlite3.Row) -> None:
        calls["n"] += 1
        if calls["n"] == 2:
            raise RuntimeError("disk on fire")
        real(conn, tx_id, account_id, row)

    monkeypatch.setattr(import_batches, "record_import_source", flaky)
    with pytest.raises(RuntimeError):
        client.post(f"/api/imports/{bid}/commit")

    monkeypatch.setattr(import_batches, "record_import_source", real)
    assert client.get("/api/transactions").json()["total_count"] == 0
    assert client.get(f"/api/imports/{bid}").json()["row_count"] == 3
    assert client.post(f"/api/imports/{bid}/commit").json()["committed_count"] == 3


def test_upload_validation(client: TestClient) -> None:
    acct, _, _ = _setup(client)
    bad = _upload(client, acct, b'"2026-13-01","A","1","","1"\n')
    assert bad.status_code == 400
    assert "invalid date" in bad.json()["detail"]
    assert client.get("/api/imports").json() == []  # nothing half-inserted
    assert _upload(client, 999, STATEMENT).status_code == 404
    assert _upload(client, acct, STATEMENT, bank_format="nope").status_code == 400
    assert _upload(client, acct, b"\n\n").status_code == 400
    fmts = client.get("/api/imports/formats").json()
    assert fmts[0]["key"] == "out_in_balance"


def test_account_delete_drops_pending_batch(client: TestClient) -> None:
    acct, _, _ = _setup(client)
    _upload(client, acct, STATEMENT)
    assert client.delete(f"/api/accounts/{acct}").status_code == 204
    assert client.get("/api/imports").json() == []
