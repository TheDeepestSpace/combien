import path from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { WasmFinanceBackend } from './wasmBackend';

const WASM_PATH = path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm');

async function buildEmptySqliteBytes(): Promise<Uint8Array> {
  const SQL = await initSqlJs({ locateFile: () => WASM_PATH });
  const db = new SQL.Database();
  db.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'CAD', profile_id TEXT);
    CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, monthly_limit REAL);
    CREATE TABLE exchange_rates (date TEXT NOT NULL, currency TEXT NOT NULL, price_for_1_cad REAL NOT NULL, PRIMARY KEY (date, currency));
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      timestamp TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      exclude_from_report INTEGER NOT NULL DEFAULT 0,
      exclude_from_total INTEGER NOT NULL DEFAULT 0,
      receiver TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO settings VALUES ('demo_as_of_date', '2026-12-20');
    INSERT INTO settings VALUES ('custom_range_start', '2026-01-01');
    INSERT INTO settings VALUES ('custom_range_end', '');
    INSERT INTO settings VALUES ('category_breakdown_from', '2026-01-01');
    INSERT INTO settings VALUES ('category_breakdown_to', '2027-01-01');
    INSERT INTO settings VALUES ('monthly_chart_months', '3');
    INSERT INTO settings VALUES ('monthly_chart_min_cutoff', '0');
  `);
  const bytes = db.export();
  db.close();
  return bytes;
}

describe('WasmFinanceBackend (sql.js)', () => {
  it('runs real SQLite queries in WASM with strict day-match FX, analytics, and exports', async () => {
    const initialBytes = await buildEmptySqliteBytes();
    const backend = new WasmFinanceBackend({
      initialBytes,
      persistToIdb: false,
      wasmLocator: () => WASM_PATH,
    });

    const health = await backend.health();
    expect(health.as_of_date).toBe('2026-12-20');

    const checking = await backend.createAccount({
      name: 'Checking',
      currency: 'CAD',
      profile_id: 'p1',
    });
    const usdCard = await backend.createAccount({
      name: 'USD Card',
      currency: 'USD',
    });

    const groceries = await backend.createCategory({ name: 'Groceries', monthly_limit: 800 });
    const salary = await backend.createCategory({ name: 'Salary' });

    await backend.createTransaction({
      account_id: checking.id,
      amount: 3000,
      timestamp: '2026-12-01 09:00:00',
      category_id: salary.id,
      receiver: 'Employer',
    });

    // USD expense without FX rate -> strict missing FX
    const usdTx = await backend.createTransaction({
      account_id: usdCard.id,
      amount: -70,
      timestamp: '2026-12-18 14:30:15',
      category_id: groceries.id,
      receiver: 'Trader Joes',
    });
    expect(usdTx.missing_fx).toBe(true);
    expect(usdTx.amount_cad).toBeNull();

    const cursBefore = await backend.getCurrencies();
    expect(cursBefore.missing_rates).toHaveLength(1);
    expect(cursBefore.missing_rates[0].date).toBe('2026-12-18');

    // Add strict daily FX rate -> resolves to -$100.00 CAD
    await backend.upsertCurrency({
      date: '2026-12-18',
      currency: 'USD',
      price_for_1_cad: 0.7,
    });

    const dash = await backend.getDashboard();
    expect(dash.net_worth_cad).toBe(2900);
    expect(dash.this_month.total_income).toBe(3000);
    expect(dash.this_month.total_spending).toBe(100);
    expect(dash.budget_trackers[0].total_spent).toBe(100);
    expect(dash.weekly_transactions).toHaveLength(1);

    // Export SQLite & CSV directly from WASM memory
    const exportedDb = await backend.exportSqliteBytes();
    expect(new TextDecoder().decode(exportedDb.slice(0, 15))).toBe('SQLite format 3');

    const csv = await backend.exportCsvText();
    expect(csv).toContain('Trader Joes');
    expect(csv).toContain('-100.00');
  });
});
