from __future__ import annotations

from collections.abc import Awaitable, Callable
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.config import AppConfig
from app.db import Database
from app.routers import accounts, categories, currencies, dashboard, imports, io, transactions

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_HEADER = "X-Requested-With"


def create_app(config: AppConfig | None = None) -> FastAPI:
    cfg = config or AppConfig.from_env()
    db = Database(cfg.db_path)

    app = FastAPI(
        title="Combien — Local Personal Finance",
        version="0.1.0",
    )
    app.state.config = cfg
    app.state.db = db

    @app.middleware("http")
    async def csrf_guard(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.method not in SAFE_METHODS:
            origin = request.headers.get("origin")
            if origin is not None and urlsplit(origin).netloc != request.headers.get("host"):
                return JSONResponse({"detail": "Cross-origin request rejected"}, status_code=403)
            if request.url.path.startswith("/api/") and not request.headers.get(CSRF_HEADER):
                return JSONResponse({"detail": f"Missing {CSRF_HEADER} header"}, status_code=403)
        return await call_next(request)

    # Added last so it runs first: reject unexpected Host headers (DNS rebinding).
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(cfg.allowed_hosts))

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "as_of_date": cfg.today().isoformat()}

    app.include_router(accounts.router)
    app.include_router(categories.router)
    app.include_router(currencies.router)
    app.include_router(transactions.router)
    app.include_router(dashboard.router)
    app.include_router(io.router)
    app.include_router(imports.router)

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
