from __future__ import annotations

import sqlite3

from fastapi import APIRouter, Depends, Query

from app.config import AppConfig
from app.db import DEFAULT_SETTINGS, Database
from app.deps import get_config, get_db
from app.models import DashboardOut, SettingsOut, SettingsUpdate
from app.services.analytics import compute_dashboard

router = APIRouter(prefix="/api", tags=["dashboard"])


def _load_settings(conn: sqlite3.Connection) -> dict[str, str]:
    result = dict(DEFAULT_SETTINGS)
    for row in conn.execute("SELECT key, value FROM settings").fetchall():
        result[str(row["key"])] = str(row["value"])
    return result


@router.get("/settings", response_model=SettingsOut)
def get_settings(db: Database = Depends(get_db)) -> SettingsOut:
    with db.connection() as conn:
        s = _load_settings(conn)
        return SettingsOut(
            custom_range_start=s["custom_range_start"],
            custom_range_end=s["custom_range_end"],
            category_breakdown_from=s["category_breakdown_from"],
            category_breakdown_to=s["category_breakdown_to"],
            monthly_chart_months=int(s["monthly_chart_months"]),
            monthly_chart_min_cutoff=float(s["monthly_chart_min_cutoff"]),
        )


@router.patch("/settings", response_model=SettingsOut)
def update_settings(payload: SettingsUpdate, db: Database = Depends(get_db)) -> SettingsOut:
    updates: dict[str, str] = {}
    if payload.custom_range_start is not None:
        updates["custom_range_start"] = payload.custom_range_start
    if payload.custom_range_end is not None:
        updates["custom_range_end"] = payload.custom_range_end
    if payload.category_breakdown_from is not None:
        updates["category_breakdown_from"] = payload.category_breakdown_from
    if payload.category_breakdown_to is not None:
        updates["category_breakdown_to"] = payload.category_breakdown_to
    if payload.monthly_chart_months is not None:
        updates["monthly_chart_months"] = str(payload.monthly_chart_months)
    if payload.monthly_chart_min_cutoff is not None:
        updates["monthly_chart_min_cutoff"] = str(payload.monthly_chart_min_cutoff)

    with db.connection() as conn:
        for k, v in updates.items():
            conn.execute(
                """
                INSERT INTO settings (key, value) VALUES (?, ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                """,
                (k, v),
            )
        s = _load_settings(conn)
        return SettingsOut(
            custom_range_start=s["custom_range_start"],
            custom_range_end=s["custom_range_end"],
            category_breakdown_from=s["category_breakdown_from"],
            category_breakdown_to=s["category_breakdown_to"],
            monthly_chart_months=int(s["monthly_chart_months"]),
            monthly_chart_min_cutoff=float(s["monthly_chart_min_cutoff"]),
        )


@router.get("/dashboard", response_model=DashboardOut)
def get_dashboard(
    db: Database = Depends(get_db),
    cfg: AppConfig = Depends(get_config),
    custom_start: str | None = None,
    custom_end: str | None = None,
    cat_from: str | None = None,
    cat_to: str | None = None,
    monthly_months: int | None = Query(default=None, ge=1, le=60),
    monthly_cutoff: float | None = Query(default=None, ge=0),
) -> DashboardOut:
    with db.connection() as conn:
        s = _load_settings(conn)
        return compute_dashboard(
            conn=conn,
            today=cfg.today(),
            custom_start=custom_start or s["custom_range_start"],
            custom_end=custom_end if custom_end is not None else s["custom_range_end"],
            cat_from=cat_from or s["category_breakdown_from"],
            cat_to=cat_to or s["category_breakdown_to"],
            monthly_months=monthly_months
            if monthly_months is not None
            else int(s["monthly_chart_months"]),
            monthly_cutoff=monthly_cutoff
            if monthly_cutoff is not None
            else float(s["monthly_chart_min_cutoff"]),
        )
