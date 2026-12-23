from __future__ import annotations

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from app.config import AppConfig
from app.main import create_app


def test_rebinding_host_rejected(client: TestClient) -> None:
    r = client.get("/api/health", headers={"Host": "evil.example.com"})
    assert r.status_code == 400
    assert (
        client.get("/api/io/export/sqlite", headers={"Host": "evil.example.com"}).status_code == 400
    )


def test_cross_origin_write_rejected(client: TestClient) -> None:
    r = client.post("/api/accounts", json={}, headers={"Origin": "http://evil.example.com"})
    assert r.status_code == 403
    r = client.delete("/api/accounts/1", headers={"Origin": "http://evil.example.com"})
    assert r.status_code == 403


def test_missing_custom_header_rejected(client: TestClient) -> None:
    r = client.delete("/api/accounts/1", headers={"X-Requested-With": ""})
    assert r.status_code == 403


def test_same_origin_write_allowed(client: TestClient) -> None:
    r = client.delete("/api/accounts/999", headers={"Origin": "http://localhost"})
    assert r.status_code != 403


def test_upload_size_limit(tmp_path: Path) -> None:
    cfg = AppConfig(
        db_path=tmp_path / "t.db",
        static_dir=None,
        fixed_today=date(2026, 12, 20),
        max_upload_bytes=10,
    )
    with TestClient(
        create_app(cfg), base_url="http://localhost", headers={"X-Requested-With": "t"}
    ) as c:
        r = c.post("/api/io/xlsm/preview", files={"file": ("a.xlsm", b"x" * 100)})
        assert r.status_code == 413


def test_replace_import_snapshots_db(client: TestClient, tmp_path: Path) -> None:
    client.post("/api/io/xlsm/import", files={"file": ("a.xlsm", b"junk")})
    assert list(tmp_path.glob("api_test.db.pre-import-*.bak"))
