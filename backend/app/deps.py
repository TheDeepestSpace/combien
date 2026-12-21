from __future__ import annotations

from fastapi import Request

from app.config import AppConfig
from app.db import Database


def get_config(request: Request) -> AppConfig:
    cfg: AppConfig = request.app.state.config
    return cfg


def get_db(request: Request) -> Database:
    db: Database = request.app.state.db
    return db
