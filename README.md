# combien ?

A 100% local-first personal finance web application backed by SQLite, built to replace an Excel (`.xlsm`) personal finance ledger without giving up Excel's speed or privacy.

- **Zero external APIs & zero telemetry**: All frontend assets are bundled into the container; currency exchange rates are entered manually with strict day-match conversion to `CAD`.
- **SQLite on your disk**: A single `.db` file mounted at `/data/combien.db`, easy to back up or inspect anytime.
- **Excel-fast keyboard entry**: `Tab` / `Enter` workflow with Expense/Income toggle + absolute amount (plus inline math like `12.50+4.99`), searchable type-ahead for Accounts and Categories, full `YYYY-MM-DD HH:MM:SS` timestamps, and sticky `Date` + `Account` across entries.
- **Historical `.xlsm` migration & Bank CSV import**: Dry-run validation preview (orphan accounts, missing strict-day FX rates, cached CAD discrepancies) before atomic SQLite import.
- **Bank statement import with review**: Upload a headerless bank CSV (date, description, money out, money in, balance) into an account; rows are staged as an uncommitted batch (excluded from balances and reports), reviewed and edited in a modal with category/receiver suggestions and duplicate flags for overlapping statements, then committed atomically. Closed without committing? A *Pending import* banner reopens it. Bank column layouts live in `backend/app/services/bank_csv.py` (`BANK_FORMATS`).
- **Full Dashboard parity**: This Week's Transactions, Monthly Category Limit tracker (Groceries + any category with a limit), This Month / Last Month / Custom Range accumulated Income/Spending/Profit charts, Per-Category Breakdown pie chart, and Monthly Spending by Category stacked bar chart with configurable month window and minimum cutoff.

---

## Quick Start (Docker — Localhost Only)

```bash
# Build and run locally (binds strictly to 127.0.0.1:8080)
docker compose up -d --build
```

Then open [http://127.0.0.1:8080](http://127.0.0.1:8080). Your SQLite database is persisted in `./data/combien.db`.

To pull the published multi-arch image from GHCR:
```bash
docker run -d --name combien \
  -p 127.0.0.1:8080:8080 \
  -v "$(pwd)/data:/data" \
  ghcr.io/thedeepestspace/combien:latest
```

---

## Interactive Browser Demo (GitHub Pages + SQLite WASM)

Try the live 3-year interactive demo directly in your browser (running real SQLite in WebAssembly via `sql.js` — zero backend or external APIs):

**[https://thedeepestspace.github.io/combien/](https://thedeepestspace.github.io/combien/)**

Deployed automatically to GitHub Pages via [.github/workflows/pages.yml](.github/workflows/pages.yml). Edits stay in your browser's `IndexedDB` and can be reset anytime with **Reset Demo Data**.

To build the browser WASM demo locally:
```bash
make build-demo
```

---

## Keyboard Workflow (Transactions Ledger)

- **`Tab` / `Shift+Tab`**: Move across `Date` → `Time (HH:MM:SS)` → `Account` → `Exp/Inc` → `Amount` → `Category` → `Receiver` → `Note`.
- **Expense / Income**: Click or press `Space`, `E`/`-` (Expense), or `I`/`+` (Income). Typing `-` or `+` in the Amount field also switches mode automatically.
- **Inline Math**: Type `12.50+4.99` in Amount to evaluate automatically.
- **Type-ahead**: Type a few letters in `Account` or `Category` and press `Tab` to pick the top match.
- **`Enter`**: Saves the transaction immediately, refreshes CAD totals, keeps `Date` and `Account` sticky, and focuses `Amount` for the next entry.

---

## Testing & Visual Regression

```bash
# Backend: mypy --strict + ruff + pytest (unit & API integration)
make test-backend

# Frontend: Vitest + React Testing Library + TypeScript check
make test-frontend

# E2E BDD (Playwright + Cucumber) + visual regression comparison
make test-e2e

# Regenerate git-tracked baseline screenshots after intentional UI changes
make update-snapshots

# Run all layers
make test-all
```

Baseline screenshots live in `tests/e2e/screenshots/baseline/` and are tracked in git. Any pixel diff above threshold saves `actual/` and `diff/` images locally (and uploads them as CI artifacts).
