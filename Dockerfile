# Stage 1: Build static React frontend (100% bundled, zero external CDN dependencies)
FROM --platform=$BUILDPLATFORM node:22-slim AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Minimal Python runtime serving FastAPI + bundled SPA + SQLite
FROM python:3.12-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    COMBIEN_DB_PATH=/data/combien.db \
    COMBIEN_STATIC_DIR=/app/static

WORKDIR /app

COPY backend/pyproject.toml /app/backend/pyproject.toml
COPY backend/app /app/backend/app
RUN pip install --no-cache-dir /app/backend

COPY --from=frontend-builder /build/frontend/dist /app/static
COPY docker/entrypoint.sh /app/entrypoint.sh

RUN useradd --create-home --uid 1000 combien \
    && chmod +x /app/entrypoint.sh \
    && mkdir -p /data \
    && chown -R combien:combien /data /app

VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/health')" || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
