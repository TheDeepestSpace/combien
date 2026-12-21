from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import AppConfig
from app.db import Database
from app.routers import accounts, categories, currencies, dashboard, io, transactions


def create_app(config: AppConfig | None = None) -> FastAPI:
    cfg = config or AppConfig.from_env()
    db = Database(cfg.db_path)

    app = FastAPI(
        title="Combien — Local Personal Finance",
        version="0.1.0",
    )
    app.state.config = cfg
    app.state.db = db

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "as_of_date": cfg.today().isoformat()}

    app.include_router(accounts.router)
    app.include_router(categories.router)
    app.include_router(currencies.router)
    app.include_router(transactions.router)
    app.include_router(dashboard.router)
    app.include_router(io.router)

    # Serve bundled frontend SPA if built (zero external CDN dependencies)
    static_root = cfg.static_dir
    if static_root is not None and static_root.exists():
        assets_dir = static_root / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        index_file = static_root / "index.html"
        resolved_root = static_root.resolve()

        @app.get("/{full_path:path}")
        def spa_fallback(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (static_root / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(resolved_root):
                return FileResponse(str(candidate))
            return FileResponse(str(index_file))

    return app


app = create_app()
