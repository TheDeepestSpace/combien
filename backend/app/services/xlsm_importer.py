from __future__ import annotations

import io
import sqlite3
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from openpyxl import load_workbook
from openpyxl.worksheet.worksheet import Worksheet

from app.models import ImportMode, MissingExchangeRate, XlsmImportResultOut, XlsmPreviewOut
from app.services.fx import convert_to_cad_strict

EXCEL_EPOCH = datetime(1899, 12, 30)


@dataclass(frozen=True)
class ParsedAccount:
    id: int
    name: str
    currency: str
    profile_id: str | None


@dataclass(frozen=True)
class ParsedCategory:
    id: int
    name: str
    monthly_limit: float | None


@dataclass(frozen=True)
class ParsedRate:
    date: str
    currency: str
    price_for_1_cad: float


@dataclass(frozen=True)
class ParsedTransaction:
    id: int
    account_id: int
    amount: float
    cached_amount_cad: float | None
    timestamp: str
    category_id: int | None
    category_name_fallback: str | None
    note: str
    exclude_from_report: bool
    exclude_from_total: bool
    receiver: str


@dataclass(frozen=True)
class ParsedWorkbook:
    accounts: list[ParsedAccount]
    categories: list[ParsedCategory]
    rates: list[ParsedRate]
    transactions: list[ParsedTransaction]
    orphan_account_ids: list[int]
    orphan_category_ids: list[int]
    missing_fx_rates: list[MissingExchangeRate]
    cad_discrepancies_count: int
    warnings: list[str]


def _normalize_header(val: Any) -> str:
    return str(val).strip().lower() if val is not None else ""


def _parse_excel_timestamp(val: Any) -> str | None:
    if val is None or val == "":
        return None
    if isinstance(val, datetime):
        return val.replace(microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(val, date):
        return f"{val.isoformat()} 00:00:00"
    if isinstance(val, (int, float)):
        total_seconds = round(float(val) * 86400)
        dt = EXCEL_EPOCH + timedelta(seconds=total_seconds)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    raw = str(val).strip()
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
        "%m/%d/%Y %H:%M:%S",
        "%m/%d/%Y",
    ):
        try:
            return datetime.strptime(raw, fmt).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return None


def _parse_excel_date(val: Any) -> str | None:
    ts = _parse_excel_timestamp(val)
    return ts[:10] if ts is not None else None


def _parse_bool_flag(val: Any) -> bool:
    if val is None:
        return False
    if isinstance(val, bool):
        return val
    if isinstance(val, (int, float)):
        return val != 0
    s = str(val).strip().lower()
    return s not in ("", "false", "0", "no")


def _parse_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return float(val)
    try:
        return float(str(val).strip().replace(",", ""))
    except ValueError:
        return None


def _parse_int(val: Any) -> int | None:
    f = _parse_float(val)
    if f is None:
        return None
    return int(round(f))


def _sheet_rows_as_dicts(ws: Worksheet) -> list[dict[str, Any]]:
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        return []
    headers = [_normalize_header(c) for c in rows[0]]
    result: list[dict[str, Any]] = []
    for row in rows[1:]:
        if all(c is None or str(c).strip() == "" for c in row):
            continue
        item: dict[str, Any] = {}
        for idx, h in enumerate(headers):
            if h:
                item[h] = row[idx] if idx < len(row) else None
        result.append(item)
    return result


def parse_xlsm_bytes(data: bytes) -> ParsedWorkbook:
    wb = load_workbook(io.BytesIO(data), data_only=True, keep_vba=False)
    warnings: list[str] = []

    required_sheets = ("Accounts", "Categories", "Currencies", "Transactions")
    missing_sheets = [s for s in required_sheets if s not in wb.sheetnames]
    if missing_sheets:
        raise ValueError(f"Workbook is missing required sheets: {', '.join(missing_sheets)}")

    # 1. Categories
    categories: list[ParsedCategory] = []
    cat_by_id: dict[int, ParsedCategory] = {}
    cat_id_by_name: dict[str, int] = {}
    for row in _sheet_rows_as_dicts(wb["Categories"]):
        cid = _parse_int(row.get("id"))
        name_raw = row.get("name")
        if cid is None or not name_raw:
            continue
        name = str(name_raw).strip()
        limit = _parse_float(row.get("monthly limit"))
        cat = ParsedCategory(id=cid, name=name, monthly_limit=limit)
        categories.append(cat)
        cat_by_id[cid] = cat
        cat_id_by_name[name.lower()] = cid

    # 2. Accounts (skip Excel 'Total' footer row)
    accounts: list[ParsedAccount] = []
    acct_by_id: dict[int, ParsedAccount] = {}
    for row in _sheet_rows_as_dicts(wb["Accounts"]):
        id_raw = row.get("id")
        if isinstance(id_raw, str) and id_raw.strip().lower() == "total":
            continue
        aid = _parse_int(id_raw)
        name_raw = row.get("name")
        if aid is None or not name_raw:
            continue
        curr = str(row.get("currency") or "CAD").strip().upper()
        prof_raw = row.get("profile id")
        prof = str(prof_raw).strip() if prof_raw is not None and str(prof_raw).strip() != "" else None
        acct = ParsedAccount(id=aid, name=str(name_raw).strip(), currency=curr, profile_id=prof)
        accounts.append(acct)
        acct_by_id[aid] = acct

    # 3. Currencies
    rates_map: dict[tuple[str, str], float] = {}
    rates: list[ParsedRate] = []
    for row in _sheet_rows_as_dicts(wb["Currencies"]):
        d = _parse_excel_date(row.get("date"))
        curr_raw = row.get("currency")
        price = _parse_float(row.get("price for 1cad"))
        if not d or not curr_raw or price is None or price <= 0:
            continue
        curr = str(curr_raw).strip().upper()
        if curr == "CAD":
            continue
        rates_map[(d, curr)] = price
    for (d, curr), price in sorted(rates_map.items()):
        rates.append(ParsedRate(date=d, currency=curr, price_for_1_cad=price))

    # 4. Transactions
    transactions: list[ParsedTransaction] = []
    orphan_accounts_set: set[int] = set()
    orphan_categories_set: set[int] = set()
    missing_fx_counts: dict[tuple[str, str], int] = defaultdict(int)
    cad_discrepancies = 0
    next_fallback_id = 1

    for idx, row in enumerate(_sheet_rows_as_dicts(wb["Transactions"]), start=2):
        aid = _parse_int(row.get("accountid"))
        amount = _parse_float(row.get("amount"))
        ts = _parse_excel_timestamp(row.get("timestamp"))
        if aid is None and amount is None and ts is None:
            continue
        if aid is None or amount is None or ts is None:
            warnings.append(f"Transactions row {idx}: skipped incomplete row (missing AccountID, Amount, or Timestamp).")
            continue

        tid = _parse_int(row.get("id"))
        if tid is None:
            tid = next_fallback_id
        next_fallback_id = max(next_fallback_id, tid + 1)

        cat_raw = row.get("categoryid")
        cid = _parse_int(cat_raw)
        cat_name_fallback: str | None = None
        if cid is None and cat_raw is not None and str(cat_raw).strip():
            cat_name_str = str(cat_raw).strip()
            cid = cat_id_by_name.get(cat_name_str.lower())
            if cid is None:
                cat_name_fallback = cat_name_str
                warnings.append(
                    f"Transactions row {idx} (ID {tid}): unknown category name '{cat_name_str}'."
                )

        if aid not in acct_by_id:
            orphan_accounts_set.add(aid)
        if cid is not None and cid not in cat_by_id:
            orphan_categories_set.add(cid)

        cached_cad = _parse_float(row.get("amount cad"))
        acct_curr = acct_by_id[aid].currency if aid in acct_by_id else "CAD"
        conv = convert_to_cad_strict(amount, acct_curr, ts, rates_map)
        if conv.amount_cad is None and conv.missing_date and conv.missing_currency:
            missing_fx_counts[(conv.missing_date, conv.missing_currency)] += 1
        elif (
            cached_cad is not None
            and conv.amount_cad is not None
            and abs(cached_cad - conv.amount_cad) > 0.02
        ):
            cad_discrepancies += 1

        note_raw = row.get("note")
        receiver_raw = row.get("receiver")
        transactions.append(
            ParsedTransaction(
                id=tid,
                account_id=aid,
                amount=amount,
                cached_amount_cad=cached_cad,
                timestamp=ts,
                category_id=cid,
                category_name_fallback=cat_name_fallback,
                note=str(note_raw).strip() if note_raw is not None else "",
                exclude_from_report=_parse_bool_flag(row.get("exclude from report")),
                exclude_from_total=_parse_bool_flag(row.get("exclude from total")),
                receiver=str(receiver_raw).strip() if receiver_raw is not None else "",
            )
        )

    orphan_accounts = sorted(orphan_accounts_set)
    orphan_categories = sorted(orphan_categories_set)
    if orphan_accounts:
        warnings.append(
            f"Transactions reference account ID(s) not present in Accounts sheet: {orphan_accounts}. "
            "Enable placeholder account creation to preserve these transactions."
        )
    if orphan_categories:
        warnings.append(
            f"Transactions reference category ID(s) not present in Categories sheet: {orphan_categories}."
        )
    if cad_discrepancies > 0:
        warnings.append(
            f"{cad_discrepancies} transaction(s) have cached Amount CAD values differing by >$0.02 from strict FX recalculation."
        )

    missing_fx_rates = [
        MissingExchangeRate(date=d, currency=c, transaction_count=cnt)
        for (d, c), cnt in sorted(missing_fx_counts.items())
    ]

    return ParsedWorkbook(
        accounts=accounts,
        categories=categories,
        rates=rates,
        transactions=transactions,
        orphan_account_ids=orphan_accounts,
        orphan_category_ids=orphan_categories,
        missing_fx_rates=missing_fx_rates,
        cad_discrepancies_count=cad_discrepancies,
        warnings=warnings,
    )


def preview_xlsm(data: bytes) -> XlsmPreviewOut:
    parsed = parse_xlsm_bytes(data)
    sample = [
        {
            "id": t.id,
            "account_id": t.account_id,
            "amount": round(t.amount, 2),
            "timestamp": t.timestamp,
            "category_id": t.category_id,
            "receiver": t.receiver,
            "note": t.note,
            "exclude_from_report": t.exclude_from_report,
            "exclude_from_total": t.exclude_from_total,
        }
        for t in parsed.transactions[:10]
    ]
    return XlsmPreviewOut(
        accounts_count=len(parsed.accounts),
        categories_count=len(parsed.categories),
        currencies_count=len(parsed.rates),
        transactions_count=len(parsed.transactions),
        orphan_account_ids=parsed.orphan_account_ids,
        orphan_category_ids=parsed.orphan_category_ids,
        missing_fx_rates=parsed.missing_fx_rates,
        cad_discrepancies_count=parsed.cad_discrepancies_count,
        warnings=parsed.warnings,
        sample_transactions=sample,
    )


def import_xlsm(
    conn: sqlite3.Connection,
    data: bytes,
    mode: ImportMode = "replace",
    create_placeholders: bool = True,
) -> XlsmImportResultOut:
    parsed = parse_xlsm_bytes(data)
    warnings = list(parsed.warnings)

    if mode == "replace":
        conn.execute("DELETE FROM transactions")
        conn.execute("DELETE FROM accounts")
        conn.execute("DELETE FROM categories")
        conn.execute("DELETE FROM exchange_rates")
        conn.execute("DELETE FROM sqlite_sequence")

    # Insert categories
    cat_count = 0
    for cat in parsed.categories:
        conn.execute(
            """
            INSERT INTO categories (id, name, monthly_limit)
            VALUES (?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, monthly_limit = excluded.monthly_limit
            """,
            (cat.id, cat.name, cat.monthly_limit),
        )
        cat_count += 1

    # Placeholder categories if needed
    for cid in parsed.orphan_category_ids:
        if create_placeholders:
            conn.execute(
                "INSERT OR IGNORE INTO categories (id, name, monthly_limit) VALUES (?, ?, NULL)",
                (cid, f"Category #{cid} (Imported)"),
            )

    # Ensure an "Uncategorized" category exists if any transaction has cid=None
    uncat_id: int | None = None
    if any(t.category_id is None for t in parsed.transactions):
        existing = conn.execute(
            "SELECT id FROM categories WHERE LOWER(name) = 'others'"
        ).fetchone()
        if existing is not None:
            uncat_id = int(existing["id"])
        else:
            cur = conn.execute(
                "INSERT INTO categories (name, monthly_limit) VALUES ('Uncategorized', NULL)"
            )
            uncat_id = int(cur.lastrowid or 1)

    # Insert accounts
    acct_count = 0
    for acct in parsed.accounts:
        conn.execute(
            """
            INSERT INTO accounts (id, name, currency, profile_id)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                currency = excluded.currency,
                profile_id = excluded.profile_id
            """,
            (acct.id, acct.name, acct.currency, acct.profile_id),
        )
        acct_count += 1

    placeholders_created: list[int] = []
    if create_placeholders:
        for aid in parsed.orphan_account_ids:
            existing_acct = conn.execute("SELECT id FROM accounts WHERE id = ?", (aid,)).fetchone()
            if existing_acct is None:
                conn.execute(
                    "INSERT INTO accounts (id, name, currency, profile_id) VALUES (?, ?, 'CAD', NULL)",
                    (aid, f"Account #{aid} (Imported)"),
                )
                placeholders_created.append(aid)

    # Insert exchange rates
    rate_count = 0
    for rate in parsed.rates:
        conn.execute(
            """
            INSERT INTO exchange_rates (date, currency, price_for_1_cad)
            VALUES (?, ?, ?)
            ON CONFLICT(date, currency) DO UPDATE SET price_for_1_cad = excluded.price_for_1_cad
            """,
            (rate.date, rate.currency, rate.price_for_1_cad),
        )
        rate_count += 1

    # Insert transactions
    tx_count = 0
    existing_accts = {
        int(r["id"]) for r in conn.execute("SELECT id FROM accounts").fetchall()
    }
    for tx in parsed.transactions:
        if tx.account_id not in existing_accts:
            warnings.append(f"Skipped transaction ID {tx.id}: missing account ID {tx.account_id}.")
            continue
        effective_cid = tx.category_id if tx.category_id is not None else uncat_id
        if effective_cid is None:
            warnings.append(f"Skipped transaction ID {tx.id}: missing category.")
            continue
        if mode == "replace":
            conn.execute(
                """
                INSERT INTO transactions (
                    id, account_id, amount, timestamp, category_id,
                    note, exclude_from_report, exclude_from_total, receiver
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tx.id,
                    tx.account_id,
                    tx.amount,
                    tx.timestamp,
                    effective_cid,
                    tx.note,
                    1 if tx.exclude_from_report else 0,
                    1 if tx.exclude_from_total else 0,
                    tx.receiver,
                ),
            )
        else:
            conn.execute(
                """
                INSERT INTO transactions (
                    account_id, amount, timestamp, category_id,
                    note, exclude_from_report, exclude_from_total, receiver
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tx.account_id,
                    tx.amount,
                    tx.timestamp,
                    effective_cid,
                    tx.note,
                    1 if tx.exclude_from_report else 0,
                    1 if tx.exclude_from_total else 0,
                    tx.receiver,
                ),
            )
        tx_count += 1

    return XlsmImportResultOut(
        accounts_imported=acct_count,
        categories_imported=cat_count,
        currencies_imported=rate_count,
        transactions_imported=tx_count,
        placeholder_accounts_created=placeholders_created,
        warnings=warnings,
    )
