from __future__ import annotations

import calendar
import sqlite3
from collections import defaultdict
from datetime import date, timedelta

from app.models import (
    AccountOut,
    AccountsSummaryOut,
    AccumulatedPoint,
    AccumulatedSeriesOut,
    BudgetLimitPoint,
    BudgetTrackerOut,
    CategoryBreakdownItem,
    CategoryBreakdownOut,
    DashboardOut,
    MonthlyCategoryBreakdownOut,
    MonthlyCategorySeries,
    WeeklyTransactionOut,
)
from app.services.fx import RateMap, convert_to_cad_strict, load_rate_map


def _month_start(d: date) -> date:
    return date(d.year, d.month, 1)


def _month_end(d: date) -> date:
    last_day = calendar.monthrange(d.year, d.month)[1]
    return date(d.year, d.month, last_day)


def _shift_month(d: date, delta_months: int) -> date:
    total_months = d.year * 12 + (d.month - 1) + delta_months
    year, month_idx = divmod(total_months, 12)
    return date(year, month_idx + 1, 1)


def compute_accounts_summary(conn: sqlite3.Connection) -> AccountsSummaryOut:
    rates = load_rate_map(conn)
    acct_rows = conn.execute(
        "SELECT id, name, UPPER(currency) AS currency, profile_id FROM accounts ORDER BY id ASC"
    ).fetchall()
    tx_rows = conn.execute(
        """
        SELECT account_id, amount, timestamp, exclude_from_total
        FROM transactions
        """
    ).fetchall()

    totals_native: dict[int, float] = defaultdict(float)
    totals_excl_native: dict[int, float] = defaultdict(float)
    totals_excl_cad: dict[int, float] = defaultdict(float)
    missing_fx_per_acct: dict[int, int] = defaultdict(int)
    acct_currency: dict[int, str] = {int(r["id"]): str(r["currency"]) for r in acct_rows}

    for tx in tx_rows:
        aid = int(tx["account_id"])
        amt = float(tx["amount"])
        totals_native[aid] += amt
        if int(tx["exclude_from_total"]) == 0:
            totals_excl_native[aid] += amt
            curr = acct_currency.get(aid, "CAD")
            conv = convert_to_cad_strict(amt, curr, str(tx["timestamp"]), rates)
            if conv.amount_cad is None:
                missing_fx_per_acct[aid] += 1
            else:
                totals_excl_cad[aid] += conv.amount_cad

    accounts: list[AccountOut] = []
    grand_total_cad = 0.0
    total_missing_fx = 0
    for r in acct_rows:
        aid = int(r["id"])
        m_fx = missing_fx_per_acct[aid]
        total_missing_fx += m_fx
        cad_val = round(totals_excl_cad[aid], 2)
        grand_total_cad += cad_val
        accounts.append(
            AccountOut(
                id=aid,
                name=str(r["name"]),
                currency=str(r["currency"]),
                profile_id=str(r["profile_id"]) if r["profile_id"] is not None else None,
                running_total=round(totals_native[aid], 2),
                running_total_with_exclusions=round(totals_excl_native[aid], 2),
                running_total_with_exclusions_cad=cad_val if m_fx == 0 else cad_val,
                missing_fx_count=m_fx,
            )
        )

    return AccountsSummaryOut(
        accounts=accounts,
        total_cad=round(grand_total_cad, 2),
        missing_fx_count=total_missing_fx,
    )


def compute_weekly_transactions(
    conn: sqlite3.Connection, today: date, rates: RateMap
) -> list[WeeklyTransactionOut]:
    monday = today - timedelta(days=today.weekday())
    monday_ts = f"{monday.isoformat()} 00:00:00"
    rows = conn.execute(
        """
        SELECT
            t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS currency,
            t.amount, t.timestamp, c.name AS category_name, t.note, t.receiver
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        JOIN categories c ON c.id = t.category_id
        WHERE t.timestamp >= ?
        ORDER BY t.timestamp DESC, t.id DESC
        """,
        (monday_ts,),
    ).fetchall()

    out: list[WeeklyTransactionOut] = []
    for r in rows:
        conv = convert_to_cad_strict(
            float(r["amount"]), str(r["currency"]), str(r["timestamp"]), rates
        )
        out.append(
            WeeklyTransactionOut(
                id=int(r["id"]),
                account_id=int(r["account_id"]),
                account_name=str(r["account_name"]),
                amount=round(float(r["amount"]), 2),
                amount_cad=round(conv.amount_cad, 2) if conv.amount_cad is not None else None,
                currency=str(r["currency"]),
                timestamp=str(r["timestamp"]),
                category_name=str(r["category_name"]),
                note=str(r["note"]),
                receiver=str(r["receiver"]),
                missing_fx=conv.amount_cad is None,
            )
        )
    return out


def compute_budget_trackers(
    conn: sqlite3.Connection, today: date, rates: RateMap
) -> list[BudgetTrackerOut]:
    cat_rows = conn.execute(
        """
        SELECT id, name, monthly_limit
        FROM categories
        WHERE monthly_limit IS NOT NULL AND monthly_limit > 0
        ORDER BY CASE WHEN LOWER(name) = 'groceries' THEN 0 ELSE 1 END, LOWER(name) ASC
        """
    ).fetchall()
    if not cat_rows:
        return []

    m_start = _month_start(today).isoformat()
    m_end = _month_end(today).isoformat()

    trackers: list[BudgetTrackerOut] = []
    for cat in cat_rows:
        cid = int(cat["id"])
        cname = str(cat["name"])
        limit = float(cat["monthly_limit"])

        tx_rows = conn.execute(
            """
            SELECT t.amount, t.timestamp, UPPER(a.currency) AS currency
            FROM transactions t
            JOIN accounts a ON a.id = t.account_id
            WHERE t.category_id = ?
              AND t.exclude_from_report = 0
              AND substr(t.timestamp, 1, 10) >= ?
              AND substr(t.timestamp, 1, 10) <= ?
            ORDER BY t.timestamp ASC, t.id ASC
            """,
            (cid, m_start, m_end),
        ).fetchall()

        cumulative = 0.0
        points: list[BudgetLimitPoint] = []
        for tx in tx_rows:
            conv = convert_to_cad_strict(
                float(tx["amount"]), str(tx["currency"]), str(tx["timestamp"]), rates
            )
            if conv.amount_cad is None:
                continue
            cumulative += -1.0 * conv.amount_cad
            ts = str(tx["timestamp"])
            points.append(
                BudgetLimitPoint(
                    timestamp=ts,
                    date=ts[:10],
                    cumulative_spent=round(cumulative, 2),
                    limit=round(limit, 2),
                )
            )

        total_spent = round(cumulative, 2)
        pct = round((total_spent / limit) * 100.0, 1) if limit > 0 else 0.0
        trackers.append(
            BudgetTrackerOut(
                category_id=cid,
                category_name=cname,
                monthly_limit=round(limit, 2),
                total_spent=total_spent,
                percent_used=pct,
                points=points,
            )
        )
    return trackers


def compute_accumulated_series(
    conn: sqlite3.Connection,
    start_date: str,
    end_date: str,
    rates: RateMap,
) -> AccumulatedSeriesOut:
    rows = conn.execute(
        """
        SELECT t.amount, t.timestamp, UPPER(a.currency) AS currency
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        WHERE t.exclude_from_report = 0
          AND substr(t.timestamp, 1, 10) >= ?
          AND substr(t.timestamp, 1, 10) <= ?
        ORDER BY t.timestamp ASC, t.id ASC
        """,
        (start_date, end_date),
    ).fetchall()

    cum_income = 0.0
    cum_spending = 0.0
    prev_income = 0.0
    prev_spending = 0.0
    missing_fx = 0
    points: list[AccumulatedPoint] = []

    for r in rows:
        conv = convert_to_cad_strict(
            float(r["amount"]), str(r["currency"]), str(r["timestamp"]), rates
        )
        if conv.amount_cad is None:
            missing_fx += 1
            continue

        val = conv.amount_cad
        if val > 0:
            cum_income += val
        elif val < 0:
            cum_spending += abs(val)

        inc_point = round(cum_income, 2) if cum_income != prev_income else None
        spd_point = round(cum_spending, 2) if cum_spending != prev_spending else None
        prev_income = cum_income
        prev_spending = cum_spending

        ts = str(r["timestamp"])
        points.append(
            AccumulatedPoint(
                timestamp=ts,
                date=ts[:10],
                income=inc_point,
                spending=spd_point,
                income_running=round(cum_income, 2),
                spending_running=round(cum_spending, 2),
                profit=round(cum_income - cum_spending, 2),
            )
        )

    return AccumulatedSeriesOut(
        start_date=start_date,
        end_date=end_date,
        total_income=round(cum_income, 2),
        total_spending=round(cum_spending, 2),
        net_profit=round(cum_income - cum_spending, 2),
        missing_fx_count=missing_fx,
        points=points,
    )


def compute_category_breakdown(
    conn: sqlite3.Connection,
    from_date: str,
    to_date: str,
    rates: RateMap,
) -> CategoryBreakdownOut:
    rows = conn.execute(
        """
        SELECT
            t.category_id, c.name AS category_name,
            t.amount, t.timestamp, UPPER(a.currency) AS currency
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        JOIN categories c ON c.id = t.category_id
        WHERE t.exclude_from_report = 0
          AND substr(t.timestamp, 1, 10) >= ?
          AND substr(t.timestamp, 1, 10) <= ?
        """,
        (from_date, to_date),
    ).fetchall()

    sums: dict[int, float] = defaultdict(float)
    names: dict[int, str] = {}
    missing_fx = 0

    for r in rows:
        conv = convert_to_cad_strict(
            float(r["amount"]), str(r["currency"]), str(r["timestamp"]), rates
        )
        if conv.amount_cad is None:
            missing_fx += 1
            continue
        cid = int(r["category_id"])
        names[cid] = str(r["category_name"])
        sums[cid] += conv.amount_cad

    # Expenses only (net < 0), sorted descending by spend magnitude
    expense_entries = [
        (cid, names[cid], abs(net)) for cid, net in sums.items() if net < -1e-9
    ]
    expense_entries.sort(key=lambda item: item[2], reverse=True)

    total_spending = sum(val for _, _, val in expense_entries)
    items = [
        CategoryBreakdownItem(
            category_id=cid,
            category_name=cname,
            amount_cad=round(val, 2),
            percentage=round((val / total_spending) * 100.0, 1) if total_spending > 0 else 0.0,
        )
        for cid, cname, val in expense_entries
    ]

    return CategoryBreakdownOut(
        from_date=from_date,
        to_date=to_date,
        total_spending=round(total_spending, 2),
        missing_fx_count=missing_fx,
        items=items,
    )


def compute_monthly_by_category(
    conn: sqlite3.Connection,
    today: date,
    num_months: int,
    min_cutoff: float,
    rates: RateMap,
) -> MonthlyCategoryBreakdownOut:
    # Chronological oldest -> newest across last `num_months` months (including current month)
    month_starts = [_shift_month(today, -i) for i in range(num_months - 1, -1, -1)]
    month_keys = [d.strftime("%Y-%m") for d in month_starts]
    month_labels = [d.strftime("%b, %Y") for d in month_starts]
    month_index = {k: idx for idx, k in enumerate(month_keys)}

    earliest = month_starts[0].isoformat()
    latest = _month_end(month_starts[-1]).isoformat()

    rows = conn.execute(
        """
        SELECT
            t.category_id, c.name AS category_name,
            t.amount, t.timestamp, UPPER(a.currency) AS currency
        FROM transactions t
        JOIN accounts a ON a.id = t.account_id
        JOIN categories c ON c.id = t.category_id
        WHERE t.exclude_from_report = 0
          AND substr(t.timestamp, 1, 10) >= ?
          AND substr(t.timestamp, 1, 10) <= ?
        """,
        (earliest, latest),
    ).fetchall()

    # net_by_cat[cid][m_idx]
    net_by_cat: dict[int, list[float]] = {}
    cat_names: dict[int, str] = {}
    missing_fx = 0

    for r in rows:
        m_key = str(r["timestamp"])[:7]
        m_idx = month_index.get(m_key)
        if m_idx is None:
            continue
        conv = convert_to_cad_strict(
            float(r["amount"]), str(r["currency"]), str(r["timestamp"]), rates
        )
        if conv.amount_cad is None:
            missing_fx += 1
            continue
        cid = int(r["category_id"])
        if cid not in net_by_cat:
            net_by_cat[cid] = [0.0] * num_months
            cat_names[cid] = str(r["category_name"])
        net_by_cat[cid][m_idx] += conv.amount_cad

    series: list[MonthlyCategorySeries] = []
    for cid, nets in net_by_cat.items():
        # backend-3: spending only (IF(net > 0, 0, net) * -1)
        # backend-4: apply min_cutoff (IF(spending > min_cutoff, spending, 0))
        filtered = [
            round(-v, 2) if (v < 0 and -v > min_cutoff) else 0.0
            for v in nets
        ]
        # backend-5: filter out categories whose total across months is 0
        total = round(sum(filtered), 2)
        if total > 0:
            series.append(
                MonthlyCategorySeries(
                    category_id=cid,
                    category_name=cat_names[cid],
                    values=filtered,
                    total=total,
                )
            )

    series.sort(key=lambda s: s.total, reverse=True)
    return MonthlyCategoryBreakdownOut(
        months=month_labels,
        month_keys=month_keys,
        num_months=num_months,
        min_cutoff=min_cutoff,
        missing_fx_count=missing_fx,
        series=series,
    )


def compute_dashboard(
    conn: sqlite3.Connection,
    today: date,
    custom_start: str,
    custom_end: str,
    cat_from: str,
    cat_to: str,
    monthly_months: int,
    monthly_cutoff: float,
) -> DashboardOut:
    rates = load_rate_map(conn)
    accounts_summary = compute_accounts_summary(conn)

    this_month_start = _month_start(today).isoformat()
    this_month_end = _month_end(today).isoformat()

    prev_month_anchor = _shift_month(today, -1)
    last_month_start = _month_start(prev_month_anchor).isoformat()
    last_month_end = _month_end(prev_month_anchor).isoformat()

    effective_custom_end = custom_end if custom_end else today.isoformat()

    return DashboardOut(
        as_of_date=today.isoformat(),
        net_worth_cad=accounts_summary.total_cad,
        accounts_missing_fx_count=accounts_summary.missing_fx_count,
        weekly_transactions=compute_weekly_transactions(conn, today, rates),
        budget_trackers=compute_budget_trackers(conn, today, rates),
        this_month=compute_accumulated_series(conn, this_month_start, this_month_end, rates),
        last_month=compute_accumulated_series(conn, last_month_start, last_month_end, rates),
        custom_range=compute_accumulated_series(conn, custom_start, effective_custom_end, rates),
        category_breakdown=compute_category_breakdown(conn, cat_from, cat_to, rates),
        monthly_by_category=compute_monthly_by_category(
            conn, today, monthly_months, monthly_cutoff, rates
        ),
    )
