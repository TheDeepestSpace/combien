from __future__ import annotations

from datetime import date

from app.db import Database
from app.services.analytics import compute_accounts_summary, compute_dashboard


def test_dashboard_analytics_matches_excel_formulas(temp_db: Database) -> None:
    with temp_db.connection() as conn:
        conn.execute(
            "INSERT INTO accounts (id, name, currency, profile_id) VALUES "
            "(1, 'Checking', 'CAD', 'P1'), (2, 'USD Wallet', 'USD', 'P1')"
        )
        conn.execute(
            "INSERT INTO categories (id, name, monthly_limit) VALUES "
            "(8, 'Groceries', 800.0), (24, 'Restaurants', NULL), (53, 'Salary', NULL)"
        )
        conn.execute("INSERT INTO exchange_rates VALUES ('2026-12-18', 'USD', 0.75)")
        conn.execute(
            """
            INSERT INTO transactions
                (account_id, amount, timestamp, category_id, note, exclude_from_report, exclude_from_total, receiver)
            VALUES
                (1, 3000.00, '2026-12-01 09:00:00', 53, 'Paycheck', 0, 0, 'Employer'),
                (1, -150.00, '2026-12-05 11:30:00', 8, 'Weekly', 0, 0, 'Metro'),
                (1, -200.00, '2026-12-16 17:15:00', 8, 'Weekly 2', 0, 0, 'IGA'),
                (2, -75.00,  '2026-12-18 19:45:00', 24, 'Dinner', 0, 0, 'Bistro'),
                (1, -500.00, '2026-12-18 20:00:00', 8, 'Transfer out', 1, 0, 'Savings'),
                (1, 999.00,  '2026-12-19 10:00:00', 53, 'Excluded from total', 1, 1, 'Adj'),
                (1, 2500.00, '2026-11-01 09:00:00', 53, 'Nov pay', 0, 0, 'Employer'),
                (1, -400.00, '2026-11-12 14:00:00', 8, 'Nov groc', 0, 0, 'Metro'),
                (1, -50.00,  '2026-11-15 12:00:00', 24, 'Small lunch', 0, 0, 'Cafe')
            """
        )

        summary = compute_accounts_summary(conn)
        acct1 = next(a for a in summary.accounts if a.id == 1)
        acct2 = next(a for a in summary.accounts if a.id == 2)
        assert acct1.running_total == 5199.00
        assert acct1.running_total_with_exclusions == 4200.00
        assert acct2.running_total == -75.00
        assert acct2.running_total_with_exclusions_cad == -100.00
        assert summary.total_cad == 4100.00

        dash = compute_dashboard(
            conn=conn,
            today=date(2026, 12, 20),  # Sunday -> Monday is 2026-12-14
            custom_start="2026-11-01",
            custom_end="2026-12-20",
            cat_from="2026-11-01",
            cat_to="2026-12-31",
            monthly_months=2,
            monthly_cutoff=60.0,
        )

        # Weekly transactions from Mon 2026-12-14 onward: 4 rows
        assert len(dash.weekly_transactions) == 4

        # Groceries budget tracker: 150 + 200 = 350 (transfer excluded from report)
        assert len(dash.budget_trackers) == 1
        assert dash.budget_trackers[0].category_name == "Groceries"
        assert dash.budget_trackers[0].total_spent == 350.0
        assert dash.budget_trackers[0].monthly_limit == 800.0

        # This month accumulated: income 3000, spending 150+200+100=450, profit 2550
        assert dash.this_month.total_income == 3000.0
        assert dash.this_month.total_spending == 450.0
        assert dash.this_month.net_profit == 2550.0

        # Last month accumulated: income 2500, spending 450, profit 2050
        assert dash.last_month.total_income == 2500.0
        assert dash.last_month.total_spending == 450.0

        # Per-category breakdown (Nov + Dec): Groceries 750, Restaurants 150
        assert [i.category_name for i in dash.category_breakdown.items] == [
            "Groceries",
            "Restaurants",
        ]
        assert dash.category_breakdown.items[0].amount_cad == 750.0
        assert dash.category_breakdown.items[1].amount_cad == 150.0

        # Monthly by category with min_cutoff=60: Nov Restaurants ($50) filtered to 0, Dec Restaurants ($100) kept
        assert dash.monthly_by_category.month_keys == ["2026-11", "2026-12"]
        by_name = {s.category_name: s.values for s in dash.monthly_by_category.series}
        assert by_name["Groceries"] == [400.0, 350.0]
        assert by_name["Restaurants"] == [0.0, 100.0]
