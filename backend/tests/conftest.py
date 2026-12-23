from __future__ import annotations

from collections.abc import Iterator
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import AppConfig
from app.db import Database
from app.main import create_app


@pytest.fixture()
def temp_db(tmp_path: Path) -> Database:
    return Database(tmp_path / "test.db")


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    cfg = AppConfig(
        db_path=tmp_path / "api_test.db",
        static_dir=None,
        fixed_today=date(2026, 12, 20),
    )
    app = create_app(cfg)
    with TestClient(app, base_url="http://localhost", headers={"X-Requested-With": "test"}) as c:
        yield c
