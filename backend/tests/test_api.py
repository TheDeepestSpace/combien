from __future__ import annotations

from fastapi.testclient import TestClient


def test_full_api_crud_transfer_fx_and_export(client: TestClient) -> None:
    assert client.get("/api/health").json()["status"] == "ok"

    # Create accounts
    a1 = client.post(
        "/api/accounts", json={"name": "Checking", "currency": "CAD", "profile_id": "main"}
    )
    assert a1.status_code == 201
    acct1_id = a1.json()["id"]

    a2 = client.post("/api/accounts", json={"name": "US Savings", "currency": "USD"})
    assert a2.status_code == 201
    acct2_id = a2.json()["id"]

    # Create categories
    c1 = client.post("/api/categories", json={"name": "Groceries", "monthly_limit": 800})
    assert c1.status_code == 201
    cat1_id = c1.json()["id"]

    c2 = client.post("/api/categories", json={"name": "Transfer"})
    assert c2.status_code == 201
    cat2_id = c2.json()["id"]

    # Create USD transaction BEFORE adding rate -> strict missing FX
    t1 = client.post(
        "/api/transactions",
        json={
            "account_id": acct2_id,
            "amount": -70.0,
            "timestamp": "2026-12-19 13:20:45",
            "category_id": cat1_id,
            "receiver": "Whole Foods",
            "note": "Dinner groceries",
        },
    )
    assert t1.status_code == 201
    assert t1.json()["missing_fx"] is True
    assert t1.json()["amount_cad"] is None

    # Currencies endpoint flags missing rate
    cur_res = client.get("/api/currencies").json()
    assert len(cur_res["missing_rates"]) == 1
    assert cur_res["missing_rates"][0]["date"] == "2026-12-19"

    # Add exact day rate -> now resolves strictly to -100 CAD
    up = client.put(
        "/api/currencies",
        json={"date": "2026-12-19", "currency": "USD", "price_for_1_cad": 0.70},
    )
    assert up.status_code == 200

    tx_list = client.get("/api/transactions").json()
    assert tx_list["total_count"] == 1
    assert tx_list["items"][0]["missing_fx"] is False
    assert tx_list["items"][0]["amount_cad"] == -100.0

    # Paired transfer shortcut
    tr = client.post(
        "/api/transactions/transfer",
        json={
            "from_account_id": acct1_id,
            "to_account_id": acct2_id,
            "from_amount": 100.0,
            "to_amount": 70.0,
            "timestamp": "2026-12-19 15:00:00",
            "category_id": cat2_id,
        },
    )
    assert tr.status_code == 201
    assert len(tr.json()) == 2
    assert tr.json()[0]["exclude_from_report"] is True
    assert tr.json()[1]["exclude_from_report"] is True

    # Settings persistence
    s_upd = client.patch(
        "/api/settings",
        json={"monthly_chart_months": 12, "monthly_chart_min_cutoff": 25.0},
    )
    assert s_upd.status_code == 200
    assert s_upd.json()["monthly_chart_months"] == 12

    # Dashboard & Exports
    dash = client.get("/api/dashboard")
    assert dash.status_code == 200
    assert dash.json()["net_worth_cad"] == -100.0

    csv_exp = client.get("/api/io/export/csv")
    assert csv_exp.status_code == 200
    assert "Whole Foods" in csv_exp.text

    db_exp = client.get("/api/io/export/sqlite")
    assert db_exp.status_code == 200
    assert db_exp.content.startswith(b"SQLite format 3")
