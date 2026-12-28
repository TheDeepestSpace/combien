from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

BASE_CURRENCY = "CAD"

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CAD',
    profile_id TEXT
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    monthly_limit REAL
);

CREATE TABLE IF NOT EXISTS exchange_rates (
    date TEXT NOT NULL,
    currency TEXT NOT NULL,
    price_for_1_cad REAL NOT NULL CHECK (price_for_1_cad > 0),
    PRIMARY KEY (date, currency)
);

CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    timestamp TEXT NOT NULL,
    category_id INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    exclude_from_report INTEGER NOT NULL DEFAULT 0 CHECK (exclude_from_report IN (0, 1)),
    exclude_from_total INTEGER NOT NULL DEFAULT 0 CHECK (exclude_from_total IN (0, 1)),
    receiver TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE RESTRICT,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- Bank CSV imports: rows land here as an uncommitted batch (never read by
-- balances/budgets/reports) until the user commits them into `transactions`.
CREATE TABLE IF NOT EXISTS import_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    bank_format TEXT NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS import_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    batch_id INTEGER NOT NULL,
    line_number INTEGER NOT NULL,
    -- Raw values from the file (used for duplicate detection; never edited)
    src_date TEXT NOT NULL,
    src_description TEXT NOT NULL,
    src_amount REAL NOT NULL,
    src_balance REAL,
    -- Editable values that become the committed transaction
    timestamp TEXT NOT NULL,
    amount REAL NOT NULL,
    category_id INTEGER,
    receiver TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    duplicate_of INTEGER,
    include INTEGER NOT NULL DEFAULT 1 CHECK (include IN (0, 1)),
    FOREIGN KEY (batch_id) REFERENCES import_batches(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
    FOREIGN KEY (duplicate_of) REFERENCES transactions(id) ON DELETE SET NULL
);

-- Source fingerprint of committed imported transactions, for overlap dedupe.
CREATE TABLE IF NOT EXISTS transaction_import_sources (
    transaction_id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL,
    src_date TEXT NOT NULL,
    src_description TEXT NOT NULL,
    src_amount REAL NOT NULL,
    src_balance REAL,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_transactions_timestamp ON transactions(timestamp);
CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category_id ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_exchange_rates_currency_date ON exchange_rates(currency, date);
CREATE INDEX IF NOT EXISTS idx_import_rows_batch_id ON import_rows(batch_id);
CREATE INDEX IF NOT EXISTS idx_tx_import_sources_match
    ON transaction_import_sources(account_id, src_date, src_description);
"""

DEFAULT_SETTINGS: dict[str, str] = {
    "custom_range_start": "2020-02-01",
    "custom_range_end": "",
    "category_breakdown_from": "2023-01-01",
    "category_breakdown_to": "2030-01-01",
    "monthly_chart_months": "7",
    "monthly_chart_min_cutoff": "0",
}


class Database:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        return conn

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        conn = self._connect()
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self.connection() as conn:
            conn.executescript(SCHEMA_SQL)
            for k, v in DEFAULT_SETTINGS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                    (k, v),
                )
