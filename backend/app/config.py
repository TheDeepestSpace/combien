from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path


@dataclass(frozen=True)
class AppConfig:
    db_path: Path
    static_dir: Path | None
    fixed_today: date | None
    allowed_hosts: tuple[str, ...] = ("localhost", "127.0.0.1", "[::1]")
    max_upload_bytes: int = 25 * 1024 * 1024

    @classmethod
    def from_env(cls) -> AppConfig:
        repo_root = Path(__file__).resolve().parents[2]
        db_raw = os.environ.get("COMBIEN_DB_PATH", str(repo_root / "data" / "combien.db"))
        static_raw = os.environ.get("COMBIEN_STATIC_DIR", "")
        fixed_today_raw = os.environ.get("COMBIEN_FIXED_TODAY", "").strip()

        static_dir: Path | None = Path(static_raw) if static_raw else None
        if static_dir is None:
            default_dist = repo_root / "frontend" / "dist"
            if default_dist.exists():
                static_dir = default_dist

        fixed_today: date | None = None
        if fixed_today_raw:
            fixed_today = date.fromisoformat(fixed_today_raw)

        hosts_raw = os.environ.get("COMBIEN_ALLOWED_HOSTS", "").strip()
        hosts = tuple(h.strip() for h in hosts_raw.split(",") if h.strip()) or (
            "localhost",
            "127.0.0.1",
            "[::1]",
        )
        max_upload = int(os.environ.get("COMBIEN_MAX_UPLOAD_BYTES", str(25 * 1024 * 1024)))

        return cls(
            db_path=Path(db_raw),
            static_dir=static_dir,
            fixed_today=fixed_today,
            allowed_hosts=hosts,
            max_upload_bytes=max_upload,
        )

    def today(self) -> date:
        if self.fixed_today is not None:
            return self.fixed_today
        return date.today()

    def now(self) -> datetime:
        if self.fixed_today is not None:
            return datetime(
                self.fixed_today.year,
                self.fixed_today.month,
                self.fixed_today.day,
                12,
                0,
                0,
            )
        return datetime.now()
