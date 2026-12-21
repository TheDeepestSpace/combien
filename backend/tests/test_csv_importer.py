from __future__ import annotations

from app.db import Database
from app.models import CsvColumnMapping
from app.services.csv_importer import import_csv, preview_csv


def test_csv_preview_import_and_deduplication(temp_db: Database) -> None:
    csv_bytes = (
        b"Date,Description,Amount,Category\n"
        b"2026-12-15,Supermarket,-64.20,Groceries\n"
        b"2026-12-16,Coffee Shop,-5.75,UnknownCat\n"
    )
    prev = preview_csv(csv_bytes)
    assert prev.headers == ["Date", "Description", "Amount", "Category"]
    assert prev.total_rows == 2

    with temp_db.connection() as conn:
        conn.execute("INSERT INTO accounts (id, name, currency) VALUES (1, 'Checking', 'CAD')")
        conn.execute("INSERT INTO categories (id, name) VALUES (1, 'Others'), (8, 'Groceries')")
        mapping = CsvColumnMapping(
            date_column="Date",
            amount_column="Amount",
            receiver_column="Description",
            category_column="Category",
            default_account_id=1,
            default_category_id=1,
            skip_duplicates=True,
        )
        res1 = import_csv(conn, csv_bytes, mapping)
        assert res1.imported_count == 2
        assert res1.skipped_duplicates == 0
        assert res1.error_rows == []

        # Re-importing should deduplicate both rows
        res2 = import_csv(conn, csv_bytes, mapping)
        assert res2.imported_count == 0
        assert res2.skipped_duplicates == 2

        rows = conn.execute("SELECT category_id, receiver, amount FROM transactions ORDER BY id").fetchall()
        assert int(rows[0]["category_id"]) == 8
        assert int(rows[1]["category_id"]) == 1
