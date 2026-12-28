"""Bank statement CSV parsing.

All per-bank column mapping lives in ``BANK_FORMATS``; add a new entry there to
support another bank's export layout.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from datetime import datetime


@dataclass(frozen=True)
class BankCsvFormat:
    key: str
    label: str
    date_col: int
    description_col: int
    money_out_col: int
    money_in_col: int
    balance_col: int | None
    date_format: str = "%Y-%m-%d"
    has_header: bool = False


BANK_FORMATS: dict[str, BankCsvFormat] = {
    "out_in_balance": BankCsvFormat(
        key="out_in_balance",
        label="Headerless: date, description, money out, money in, balance",
        date_col=0,
        description_col=1,
        money_out_col=2,
        money_in_col=3,
        balance_col=4,
    ),
}
DEFAULT_BANK_FORMAT = "out_in_balance"


@dataclass(frozen=True)
class ParsedBankRow:
    line_number: int
    date: str  # YYYY-MM-DD
    description: str
    amount: float  # money out -> negative, money in -> positive
    balance: float | None


class BankCsvError(ValueError):
    def __init__(self, errors: list[str]) -> None:
        super().__init__("; ".join(errors[:5]) + (" ..." if len(errors) > 5 else ""))
        self.errors = errors


def _parse_money(raw: str) -> float | None:
    s = raw.strip().replace("$", "").replace(",", "").replace(" ", "")
    if not s:
        return None
    return float(s)


def parse_bank_csv(data: bytes, fmt: BankCsvFormat) -> list[ParsedBankRow]:
    """Parse a bank CSV. Raises ``BankCsvError`` listing every bad line."""
    text = data.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text), delimiter=",", quotechar='"')
    needed = max(
        c
        for c in (
            fmt.date_col,
            fmt.description_col,
            fmt.money_out_col,
            fmt.money_in_col,
            fmt.balance_col if fmt.balance_col is not None else 0,
        )
    )
    rows: list[ParsedBankRow] = []
    errors: list[str] = []
    for line_number, cells in enumerate(reader, start=1):
        if fmt.has_header and line_number == 1:
            continue
        if not any(c.strip() for c in cells):
            continue
        if len(cells) <= needed:
            errors.append(f"Line {line_number}: expected {needed + 1} columns, got {len(cells)}")
            continue
        try:
            date = datetime.strptime(cells[fmt.date_col].strip(), fmt.date_format).strftime(
                "%Y-%m-%d"
            )
        except ValueError:
            errors.append(f"Line {line_number}: invalid date '{cells[fmt.date_col].strip()}'")
            continue
        try:
            money_out = _parse_money(cells[fmt.money_out_col])
            money_in = _parse_money(cells[fmt.money_in_col])
            balance = _parse_money(cells[fmt.balance_col]) if fmt.balance_col is not None else None
        except ValueError:
            errors.append(f"Line {line_number}: invalid amount")
            continue
        if money_out is None and money_in is None:
            errors.append(f"Line {line_number}: both money out and money in are empty")
            continue
        amount = round(abs(money_in or 0.0) - abs(money_out or 0.0), 2)
        rows.append(
            ParsedBankRow(
                line_number=line_number,
                date=date,
                description=" ".join(cells[fmt.description_col].split()),
                amount=amount,
                balance=balance,
            )
        )
    if errors:
        raise BankCsvError(errors)
    return rows
