from __future__ import annotations

import argparse
import calendar
import random
from datetime import date, timedelta
from pathlib import Path

from app.config import AppConfig
from app.db import Database

DEMO_ACCOUNTS: list[tuple[str, str, str | None]] = [
    ("Checking", "CAD", "main-cad"),
    ("High-Interest Savings", "CAD", "main-cad"),
    ("Cashback Credit Card", "CAD", "main-cad"),
    ("US Travel Card", "USD", "travel-fx"),
    ("Euro Trip Wallet", "EUR", "travel-fx"),
]

DEMO_CATEGORIES: list[tuple[str, float | None]] = [
    ("Barber", None),
    ("Bills & Utilities", None),
    ("Bonus", None),
    ("Books", None),
    ("Bus", None),
    ("Café", 80.0),
    ("Car", None),
    ("Clothing", None),
    ("Cloud Services", None),
    ("Delivery", None),
    ("Dividends", None),
    ("Electricity", None),
    ("Electronics", None),
    ("Fast food", None),
    ("Gifts", None),
    ("Groceries", 800.0),
    ("Health & Fitness", None),
    ("Home Improvement", None),
    ("Hotels", None),
    ("Household items", None),
    ("Insurances", None),
    ("Interest Money", None),
    ("Internet", None),
    ("Liqueur", None),
    ("Others", None),
    ("Parking Fees", None),
    ("Personal Care", None),
    ("Petrol", None),
    ("Pharmacy", None),
    ("Phone", None),
    ("Recreation", None),
    ("Refund", None),
    ("Rentals", None),
    ("Restaurants", 300.0),
    ("Salary", None),
    ("Saving", None),
    ("Software", None),
    ("Tax return", None),
    ("Taxi", None),
    ("Travel", None),
]


def _ts(d: date, rng: random.Random, hour_lo: int, hour_hi: int) -> str:
    h = rng.randint(hour_lo, hour_hi)
    m = rng.randint(0, 59)
    s = rng.randint(0, 59)
    return f"{d.isoformat()} {h:02d}:{m:02d}:{s:02d}"


def _clamp_day(year: int, month: int, day: int) -> date:
    last = calendar.monthrange(year, month)[1]
    return date(year, month, min(day, last))


def generate_demo_data(
    db_path: Path,
    years: int = 3,
    end_date: date | None = None,
    seed: int = 42,
    include_missing_fx: bool = False,
) -> dict[str, int]:
    rng = random.Random(seed)
    today = end_date or date.today()
    start_date = date(today.year - years + 1, 1, 1)

    db = Database(db_path)

    with db.connection() as conn:
        conn.execute("DELETE FROM transactions")
        conn.execute("DELETE FROM accounts")
        conn.execute("DELETE FROM categories")
        conn.execute("DELETE FROM exchange_rates")
        conn.execute("DELETE FROM sqlite_sequence")

        acct_ids: dict[str, int] = {}
        for name, curr, prof in DEMO_ACCOUNTS:
            cur = conn.execute(
                "INSERT INTO accounts (name, currency, profile_id) VALUES (?, ?, ?)",
                (name, curr, prof),
            )
            acct_ids[name] = int(cur.lastrowid or 0)

        cat_ids: dict[str, int] = {}
        for name, limit in DEMO_CATEGORIES:
            cur = conn.execute(
                "INSERT INTO categories (name, monthly_limit) VALUES (?, ?)",
                (name, limit),
            )
            cat_ids[name] = int(cur.lastrowid or 0)

        # Track FX rates needed for strict day-match (date, currency) -> rate
        fx_rates: dict[tuple[str, str], float] = {}
        tx_rows: list[tuple[int, float, str, int, str, int, int, str]] = []

        def ensure_fx(d: date, curr: str) -> None:
            key = (d.isoformat(), curr)
            if key in fx_rates:
                return
            # Smooth realistic drift over 3 years
            progress = (d - start_date).days / max(1, (today - start_date).days)
            if curr == "USD":
                base = 0.745 - 0.035 * progress + rng.uniform(-0.008, 0.008)
            else:  # EUR
                base = 0.685 - 0.025 * progress + rng.uniform(-0.008, 0.008)
            fx_rates[key] = round(base, 4)

        def add_tx(
            account: str,
            amount: float,
            d: date,
            category: str,
            receiver: str,
            note: str = "",
            *,
            hour_lo: int = 9,
            hour_hi: int = 20,
            exclude_report: bool = False,
            exclude_total: bool = False,
            skip_fx: bool = False,
        ) -> None:
            if d > today:
                return
            if account == "US Travel Card" and not skip_fx:
                ensure_fx(d, "USD")
            elif account == "Euro Trip Wallet" and not skip_fx:
                ensure_fx(d, "EUR")
            tx_rows.append(
                (
                    acct_ids[account],
                    round(amount, 2),
                    _ts(d, rng, hour_lo, hour_hi),
                    cat_ids[category],
                    note,
                    1 if exclude_report else 0,
                    1 if exclude_total else 0,
                    receiver,
                )
            )

        # Opening balances on start_date
        add_tx("Checking", 3850.00, start_date, "Saving", "Opening Balance", "Initial balance", hour_lo=8, hour_hi=8, exclude_report=True)
        add_tx("High-Interest Savings", 16500.00, start_date, "Saving", "Opening Balance", "Initial balance", hour_lo=8, hour_hi=8, exclude_report=True)
        add_tx("US Travel Card", 450.00, start_date, "Saving", "Opening Balance", "Initial USD balance", hour_lo=8, hour_hi=8, exclude_report=True)
        add_tx("Euro Trip Wallet", 320.00, start_date, "Saving", "Opening Balance", "Initial EUR balance", hour_lo=8, hour_hi=8, exclude_report=True)

        # Bi-weekly salary schedule starting first Friday of start_date year
        pay_day = start_date
        while pay_day.weekday() != 4:  # Friday
            pay_day += timedelta(days=1)
        while pay_day <= today:
            yr_idx = pay_day.year - start_date.year
            net_pay = 2350.00 + yr_idx * 165.00
            add_tx("Checking", net_pay, pay_day, "Salary", "Northstar Tech Inc.", "Bi-weekly payroll", hour_lo=7, hour_hi=8)
            pay_day += timedelta(days=14)

        grocery_stores = ["Metro", "IGA", "Costco", "Provigo", "Farm Boy", "Adonis"]
        cafes = ["Café Olimpico", "Tim Hortons", "Saint-Henri", "Crew Collective", "Second Cup"]
        restaurants = ["Bistro St-Laurent", "Sushi Shop", "Pizzeria No.900", "L'Avenue", "Thai Express", "Ramen Nakamichi"]
        gas_stations = ["Shell", "Petro-Canada", "Esso", "Ultramar"]

        # Iterate month by month
        cur_year, cur_month = start_date.year, start_date.month
        while (cur_year, cur_month) <= (today.year, today.month):
            yr_idx = cur_year - start_date.year
            m_days = calendar.monthrange(cur_year, cur_month)[1]

            # 1. Fixed monthly bills
            rent_amt = -(1680.00 + yr_idx * 65.00)
            add_tx("Checking", rent_amt, date(cur_year, cur_month, 1), "Rentals", "Habitat Properties", f"Rent {cur_year}-{cur_month:02d}", hour_lo=8, hour_hi=9)

            # Winter electricity spikes (Dec-Feb)
            elec_base = 128.0 if cur_month in (12, 1, 2) else (78.0 if cur_month in (3, 11) else 54.0)
            add_tx("Checking", -(elec_base + rng.uniform(-9, 12)), _clamp_day(cur_year, cur_month, 6), "Electricity", "Hydro-Québec", "Monthly hydro bill", hour_lo=9, hour_hi=10)
            add_tx("Cashback Credit Card", -68.99, _clamp_day(cur_year, cur_month, 4), "Internet", "Fizz Internet", "Home fiber", hour_lo=8, hour_hi=10)
            add_tx("Cashback Credit Card", -44.84, _clamp_day(cur_year, cur_month, 9), "Phone", "Public Mobile", "Mobile plan", hour_lo=8, hour_hi=10)
            add_tx("Checking", -(118.50 + yr_idx * 4.50), _clamp_day(cur_year, cur_month, 12), "Insurances", "Desjardins Insurance", "Tenant & auto insurance", hour_lo=9, hour_hi=10)
            add_tx("Cashback Credit Card", -54.99, _clamp_day(cur_year, cur_month, 3), "Health & Fitness", "Éconofitness", "Gym membership", hour_lo=7, hour_hi=8)
            add_tx("Cashback Credit Card", -16.99, _clamp_day(cur_year, cur_month, 14), "Cloud Services", "Backblaze & iCloud", "Cloud backup", hour_lo=9, hour_hi=11)
            add_tx("Cashback Credit Card", -24.50, _clamp_day(cur_year, cur_month, 18), "Software", "JetBrains / Tools", "Dev subscription", hour_lo=10, hour_hi=12)

            # 2. Monthly passive income & savings transfer
            savings_interest = round(52.0 + yr_idx * 24.0 + rng.uniform(-3, 5), 2)
            add_tx("High-Interest Savings", savings_interest, _clamp_day(cur_year, cur_month, 28), "Interest Money", "EQ Bank", "Monthly interest", hour_lo=22, hour_hi=23)

            if cur_month in (3, 6, 9, 12):
                div_amt = round(145.0 + yr_idx * 38.0 + rng.uniform(-8, 12), 2)
                add_tx("High-Interest Savings", div_amt, _clamp_day(cur_year, cur_month, 15), "Dividends", "XEQT ETF", "Quarterly distribution", hour_lo=16, hour_hi=17)

            if cur_month == 4:
                add_tx("Checking", round(1150.0 + rng.uniform(-150, 280), 2), _clamp_day(cur_year, cur_month, 22), "Tax return", "CRA / Revenu Québec", "Annual tax refund", hour_lo=9, hour_hi=11)

            if cur_month == 12:
                add_tx("Checking", round(2200.0 + yr_idx * 350.0, 2), _clamp_day(cur_year, cur_month, 15), "Bonus", "Northstar Tech Inc.", "Year-end performance bonus", hour_lo=8, hour_hi=9)

            # Monthly transfer to savings (excluded from report)
            save_xfer = 650.00 + yr_idx * 100.00
            xfer_date = _clamp_day(cur_year, cur_month, 16)
            add_tx("Checking", -save_xfer, xfer_date, "Saving", "High-Interest Savings", "Transferred to Savings", hour_lo=12, hour_hi=12, exclude_report=True)
            add_tx("High-Interest Savings", save_xfer, xfer_date, "Saving", "Checking", "Received from Checking", hour_lo=12, hour_hi=12, exclude_report=True)

            # 3. Weekly groceries (4-6 trips/month totaling ~$620-$790 CAD)
            for week_start in (2, 8, 14, 20, 25):
                g_day = min(m_days, week_start + rng.randint(0, 2))
                g_date = date(cur_year, cur_month, g_day)
                store = rng.choice(grocery_stores)
                amt = -(185.0 + rng.uniform(-25, 45)) if store == "Costco" else -(105.0 + rng.uniform(-35, 55))
                add_tx("Cashback Credit Card", amt, g_date, "Groceries", store, "Weekly groceries", hour_lo=16, hour_hi=19)

            # 4. Cafes (6-9 small purchases)
            for _ in range(rng.randint(6, 9)):
                c_date = date(cur_year, cur_month, rng.randint(1, m_days))
                add_tx("Cashback Credit Card", -rng.uniform(4.25, 11.80), c_date, "Café", rng.choice(cafes), "Coffee & pastry", hour_lo=8, hour_hi=15)

            # 5. Restaurants & Delivery (3-5 per month)
            for _ in range(rng.randint(3, 5)):
                r_date = date(cur_year, cur_month, rng.randint(1, m_days))
                add_tx("Cashback Credit Card", -rng.uniform(28.0, 92.0), r_date, "Restaurants", rng.choice(restaurants), "Dinner out", hour_lo=18, hour_hi=21)
            for _ in range(rng.randint(1, 2)):
                d_date = date(cur_year, cur_month, rng.randint(1, m_days))
                add_tx("Cashback Credit Card", -rng.uniform(24.0, 48.0), d_date, "Delivery", "Uber Eats", "Takeout", hour_lo=19, hour_hi=21)

            # 6. Transit & Car
            add_tx("Cashback Credit Card", -97.00, _clamp_day(cur_year, cur_month, 1), "Bus", "STM Opus", "Monthly transit pass", hour_lo=7, hour_hi=9)
            for _ in range(2):
                p_date = date(cur_year, cur_month, rng.randint(1, m_days))
                add_tx("Cashback Credit Card", -rng.uniform(52.0, 74.0), p_date, "Petrol", rng.choice(gas_stations), "Fuel fill-up", hour_lo=11, hour_hi=18)

            # 7. Occasional lifestyle categories
            if cur_month % 2 == 1:
                add_tx("Cashback Credit Card", -rng.uniform(35.0, 48.0), _clamp_day(cur_year, cur_month, 11), "Barber", "Salon St-Denis", "Haircut", hour_lo=13, hour_hi=17)
            if rng.random() < 0.7:
                add_tx("Cashback Credit Card", -rng.uniform(18.0, 62.0), date(cur_year, cur_month, rng.randint(1, m_days)), "Pharmacy", "Jean Coutu", "Personal & pharmacy", hour_lo=12, hour_hi=18)
            if rng.random() < 0.55:
                add_tx("Cashback Credit Card", -rng.uniform(22.0, 78.0), date(cur_year, cur_month, rng.randint(1, m_days)), "Household items", "Canadian Tire", "Home supplies", hour_lo=11, hour_hi=17)
            if rng.random() < 0.45:
                add_tx("Cashback Credit Card", -rng.uniform(45.0, 165.0), date(cur_year, cur_month, rng.randint(1, m_days)), "Clothing", rng.choice(["Uniqlo", "Simons", "MEC"]), "Seasonal apparel", hour_lo=13, hour_hi=18)
            if rng.random() < 0.5:
                add_tx("Cashback Credit Card", -rng.uniform(19.0, 58.0), date(cur_year, cur_month, rng.randint(1, m_days)), "Books", "Indigo", "Books", hour_lo=14, hour_hi=19)
            if rng.random() < 0.4:
                add_tx("Cashback Credit Card", -rng.uniform(28.0, 85.0), date(cur_year, cur_month, rng.randint(1, m_days)), "Liqueur", "SAQ", "Wine & spirits", hour_lo=16, hour_hi=19)
            if cur_month in (5, 11):
                add_tx("Cashback Credit Card", -rng.uniform(120.0, 420.0), _clamp_day(cur_year, cur_month, 21), "Electronics", "Best Buy", "Tech upgrade", hour_lo=14, hour_hi=18)
            if cur_month == 12:
                add_tx("Cashback Credit Card", -rng.uniform(160.0, 290.0), _clamp_day(cur_year, cur_month, 12), "Gifts", "Holiday Shopping", "Family gifts", hour_lo=13, hour_hi=17)

            # 8. Multi-currency travel trips (USD & EUR with strict daily FX rates)
            if cur_month in (3, 7, 10):
                trip_d1 = _clamp_day(cur_year, cur_month, 17)
                trip_d2 = _clamp_day(cur_year, cur_month, 18)
                add_tx("US Travel Card", -rng.uniform(140.0, 260.0), trip_d1, "Hotels", "Vermont Inn", "Weekend trip hotel (USD)", hour_lo=15, hour_hi=17)
                add_tx("US Travel Card", -rng.uniform(42.0, 88.0), trip_d1, "Restaurants", "Burlington Bistro", "Trip dinner (USD)", hour_lo=19, hour_hi=21)
                add_tx("US Travel Card", -rng.uniform(35.0, 75.0), trip_d2, "Groceries", "Trader Joe's", "US snacks & groceries", hour_lo=11, hour_hi=14)
            if cur_month == 8:
                eu_d1 = _clamp_day(cur_year, cur_month, 10)
                eu_d2 = _clamp_day(cur_year, cur_month, 12)
                add_tx("Euro Trip Wallet", -rng.uniform(220.0, 380.0), eu_d1, "Travel", "SNCF / Air France", "Summer Europe transit (EUR)", hour_lo=10, hour_hi=14)
                add_tx("Euro Trip Wallet", -rng.uniform(55.0, 110.0), eu_d2, "Restaurants", "Brasserie Lyon", "Summer dinner (EUR)", hour_lo=19, hour_hi=21)

            # Monthly credit card bill payoff transfer (excluded from report)
            cc_pay = round(1450.0 + rng.uniform(-120, 180), 2)
            cc_date = _clamp_day(cur_year, cur_month, 24)
            add_tx("Checking", -cc_pay, cc_date, "Saving", "Cashback Credit Card", "Credit card payment", hour_lo=11, hour_hi=11, exclude_report=True)
            add_tx("Cashback Credit Card", cc_pay, cc_date, "Saving", "Checking", "Credit card payment received", hour_lo=11, hour_hi=11, exclude_report=True)

            # Advance month
            if cur_month == 12:
                cur_year += 1
                cur_month = 1
            else:
                cur_month += 1

        # Add one explicit 'exclude_from_total' audit row so Accounts page shows both balance columns meaningfully
        add_tx(
            "Checking",
            125.00,
            today - timedelta(days=3),
            "Refund",
            "Pending Deposit Hold",
            "Excluded from running total",
            hour_lo=10,
            hour_hi=11,
            exclude_report=True,
            exclude_total=True,
        )

        # Ensure lively transactions inside the current week (Mon..today)
        monday = today - timedelta(days=today.weekday())
        add_tx("Cashback Credit Card", -64.80, monday, "Groceries", "Metro", "Fresh produce", hour_lo=17, hour_hi=18)
        add_tx("Cashback Credit Card", -6.45, min(today, monday + timedelta(days=1)), "Café", "Café Olimpico", "Morning espresso", hour_lo=8, hour_hi=9)
        add_tx("US Travel Card", -38.50, min(today, monday + timedelta(days=2)), "Software", "US SaaS Tool", "Annual domain renewal (USD)", hour_lo=14, hour_hi=15, skip_fx=include_missing_fx)
        add_tx("Cashback Credit Card", -78.25, min(today, monday + timedelta(days=3)), "Restaurants", "Ramen Nakamichi", "Dinner with friends", hour_lo=19, hour_hi=20)
        add_tx("Cashback Credit Card", -132.40, today, "Groceries", "Costco", "Weekend stock-up", hour_lo=11, hour_hi=13)

        # Persist exchange rates & transactions
        conn.executemany(
            "INSERT INTO exchange_rates (date, currency, price_for_1_cad) VALUES (?, ?, ?)",
            [(d, c, r) for (d, c), r in sorted(fx_rates.items())],
        )
        conn.executemany(
            """
            INSERT INTO transactions (
                account_id, amount, timestamp, category_id,
                note, exclude_from_report, exclude_from_total, receiver
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            tx_rows,
        )

        # Set default dashboard ranges to show the full 3-year demo cleanly
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('custom_range_start', ?)",
            (start_date.isoformat(),),
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('custom_range_end', '')",
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('category_breakdown_from', ?)",
            (start_date.isoformat(),),
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('category_breakdown_to', ?)",
            (f"{today.year + 1}-01-01",),
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('monthly_chart_months', '12')",
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('monthly_chart_min_cutoff', '50')",
        )
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('demo_as_of_date', ?)",
            (today.isoformat(),),
        )

    return {
        "accounts": len(DEMO_ACCOUNTS),
        "categories": len(DEMO_CATEGORIES),
        "exchange_rates": len(fx_rates),
        "transactions": len(tx_rows),
    }


def main() -> None:
    cfg = AppConfig.from_env()
    parser = argparse.ArgumentParser(
        description="Generate 2-3 years of realistic multi-currency demo personal finance data."
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=cfg.db_path,
        help="Target SQLite database path (default: COMBIEN_DB_PATH)",
    )
    parser.add_argument(
        "--years",
        type=int,
        default=3,
        help="Number of calendar years of history to generate (default: 3)",
    )
    parser.add_argument(
        "--end-date",
        type=str,
        default="",
        help="End date YYYY-MM-DD (default: today)",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Deterministic PRNG seed (default: 42)",
    )
    parser.add_argument(
        "--include-missing-fx",
        action="store_true",
        help="Intentionally omit 1 recent USD FX rate to showcase strict missing-FX alerts",
    )
    args = parser.parse_args()

    end_d = date.fromisoformat(args.end_date) if args.end_date else cfg.today()
    stats = generate_demo_data(
        db_path=args.db,
        years=args.years,
        end_date=end_d,
        seed=args.seed,
        include_missing_fx=args.include_missing_fx,
    )
    print(
        f"Seeded {args.db} ({args.years} years ending {end_d.isoformat()}): "
        f"{stats['accounts']} accounts, {stats['categories']} categories, "
        f"{stats['exchange_rates']} FX rates, {stats['transactions']} transactions."
    )


if __name__ == "__main__":
    main()
