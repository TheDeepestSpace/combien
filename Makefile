.PHONY: test-backend test-frontend build-frontend build-demo test-e2e update-snapshots test-all docker-build seed-demo

test-backend:
	cd backend && .venv/bin/mypy app tests && .venv/bin/ruff check app tests && .venv/bin/pytest -v

test-frontend:
	cd frontend && npm test && npm run typecheck

build-frontend:
	cd frontend && npm run build

build-demo:
	mkdir -p frontend/public
	cd backend && .venv/bin/python -m app.scripts.seed_demo --db ../frontend/public/demo.db --years 3 --seed 42
	cp frontend/node_modules/sql.js/dist/sql-wasm.wasm frontend/public/sql-wasm.wasm
	cd frontend && VITE_DEMO_MODE=true npm run build -- --outDir dist-demo

test-e2e: build-frontend
	cd tests/e2e && npm test

update-snapshots: build-frontend
	cd tests/e2e && npm run test:update-snapshots

test-all: test-backend test-frontend test-e2e

seed-demo:
	cd backend && COMBIEN_DB_PATH=/workspaces/combien/data/combien.db .venv/bin/python -m app.scripts.seed_demo --years 3

docker-build:
	docker build -t combien:local .
