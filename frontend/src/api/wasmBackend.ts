import initSqlJs from 'sql.js';
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import type {
  Account,
  AccountsSummary,
  AccumulatedPoint,
  AccumulatedSeries,
  AppSettings,
  BudgetLimitPoint,
  BudgetTracker,
  Category,
  CategoryBreakdown,
  CategoryBreakdownItem,
  CsvColumnMapping,
  CsvImportResult,
  CsvPreview,
  CurrenciesResponse,
  DashboardData,
  ExchangeRate,
  MissingExchangeRate,
  MonthlyCategoryBreakdown,
  MonthlyCategorySeries,
  Transaction,
  TransactionsPage,
  WeeklyTransaction,
} from '../types/finance';

const IDB_NAME = 'combien_wasm_demo_v1';
const IDB_STORE = 'sqlite_blobs';
const IDB_KEY = 'combien.db';
const BASE_CURRENCY = 'CAD';

const DEFAULT_SETTINGS: AppSettings = {
  custom_range_start: '2020-02-01',
  custom_range_end: '',
  category_breakdown_from: '2023-01-01',
  category_breakdown_to: '2030-01-01',
  monthly_chart_months: 7,
  monthly_chart_min_cutoff: 0,
};

type RowObj = Record<string, SqlValue>;

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function queryAll(db: Database, sql: string, params: SqlValue[] = []): RowObj[] {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) stmt.bind(params);
    const out: RowObj[] = [];
    while (stmt.step()) {
      out.push(stmt.getAsObject());
    }
    return out;
  } finally {
    stmt.free();
  }
}

function queryOne(db: Database, sql: string, params: SqlValue[] = []): RowObj | null {
  const rows = queryAll(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function normalizeTimestamp(raw: string): string {
  const s = raw.trim().replace('T', ' ');
  return s.length === 10 ? `${s} 00:00:00` : s;
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function monthStartIso(d: Date): string {
  return formatIsoDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
}

function monthEndIso(d: Date): string {
  return formatIsoDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

function shiftMonth(d: Date, delta: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1));
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatMonthLabel(d: Date): string {
  return `${MONTH_NAMES[d.getUTCMonth()]}, ${d.getUTCFullYear()}`;
}

// --- IndexedDB persistence helpers (no-op in non-browser/test environments) ---

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadBlobFromIdb(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (val instanceof Uint8Array) resolve(val);
        else if (val instanceof ArrayBuffer) resolve(new Uint8Array(val));
        else resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveBlobToIdb(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearBlobFromIdb(): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Core SQLite WASM Engine ---

export class WasmFinanceBackend {
  private sqlJs: SqlJsStatic | null = null;
  private db: Database | null = null;
  private initPromise: Promise<Database> | null = null;
  private readonly persistToIdb: boolean;
  private readonly initialBytes?: Uint8Array;
  private readonly wasmLocator?: (file: string) => string;

  constructor(options?: {
    initialBytes?: Uint8Array;
    persistToIdb?: boolean;
    wasmLocator?: (file: string) => string;
  }) {
    this.initialBytes = options?.initialBytes;
    this.persistToIdb = options?.persistToIdb ?? true;
    this.wasmLocator = options?.wasmLocator;
  }

  private async getDb(): Promise<Database> {
    if (this.db) return this.db;
    if (!this.initPromise) {
      this.initPromise = this.initialize();
    }
    return this.initPromise;
  }

  private async initialize(): Promise<Database> {
    const baseUrl = import.meta.env?.BASE_URL ?? '/';
    const locateFile =
      this.wasmLocator ?? (() => `${baseUrl}sql-wasm.wasm`);
    if (!this.sqlJs) {
      this.sqlJs = await initSqlJs({ locateFile });
    }

    let bytes: Uint8Array | null = this.initialBytes ?? null;
    if (!bytes && this.persistToIdb) {
      bytes = await loadBlobFromIdb();
    }
    if (!bytes) {
      const res = await fetch(`${baseUrl}demo.db`);
      if (!res.ok) {
        throw new Error(`Failed to load demo SQLite database (${res.status})`);
      }
      bytes = new Uint8Array(await res.arrayBuffer());
    }

    const db = new this.sqlJs.Database(bytes);
    db.run('PRAGMA foreign_keys = ON;');
    this.db = db;
    return db;
  }

  private async persist(): Promise<void> {
    if (!this.persistToIdb || !this.db) return;
    await saveBlobToIdb(this.db.export());
  }

  async resetDemo(): Promise<void> {
    await clearBlobFromIdb();
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.initPromise = null;
    await this.getDb();
  }

  private getAsOfDate(db: Database): string {
    const row = queryOne(db, "SELECT value FROM settings WHERE key = 'demo_as_of_date'");
    if (row && typeof row.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.value)) {
      return row.value;
    }
    const maxTx = queryOne(db, 'SELECT MAX(substr(timestamp, 1, 10)) AS d FROM transactions');
    if (maxTx && typeof maxTx.d === 'string' && maxTx.d.length === 10) {
      return maxTx.d;
    }
    return new Date().toISOString().slice(0, 10);
  }

  private loadRateMap(db: Database): Map<string, number> {
    const rows = queryAll(
      db,
      'SELECT date, UPPER(currency) AS currency, price_for_1_cad FROM exchange_rates',
    );
    const map = new Map<string, number>();
    for (const r of rows) {
      map.set(`${String(r.date)}|${String(r.currency)}`, Number(r.price_for_1_cad));
    }
    return map;
  }

  private convertStrict(
    amount: number,
    currency: string,
    timestamp: string,
    rates: Map<string, number>,
  ): number | null {
    const curr = currency.trim().toUpperCase();
    if (curr === BASE_CURRENCY) return amount;
    const rate = rates.get(`${timestamp.slice(0, 10)}|${curr}`);
    if (rate === undefined || rate <= 0) return null;
    return amount / rate;
  }

  async health(): Promise<{ status: string; as_of_date: string }> {
    const db = await this.getDb();
    return { status: 'ok', as_of_date: this.getAsOfDate(db) };
  }

  // --- Accounts ---

  private computeAccountsSummary(db: Database): AccountsSummary {
    const rates = this.loadRateMap(db);
    const accts = queryAll(
      db,
      'SELECT id, name, UPPER(currency) AS currency, profile_id FROM accounts ORDER BY id ASC',
    );
    const txs = queryAll(
      db,
      'SELECT account_id, amount, timestamp, exclude_from_total FROM transactions',
    );

    const totalsNative = new Map<number, number>();
    const totalsExclNative = new Map<number, number>();
    const totalsExclCad = new Map<number, number>();
    const missingFxPerAcct = new Map<number, number>();
    const acctCurr = new Map<number, string>();

    for (const a of accts) {
      acctCurr.set(Number(a.id), String(a.currency));
    }

    for (const tx of txs) {
      const aid = Number(tx.account_id);
      const amt = Number(tx.amount);
      totalsNative.set(aid, (totalsNative.get(aid) ?? 0) + amt);
      if (Number(tx.exclude_from_total) === 0) {
        totalsExclNative.set(aid, (totalsExclNative.get(aid) ?? 0) + amt);
        const cad = this.convertStrict(
          amt,
          acctCurr.get(aid) ?? BASE_CURRENCY,
          String(tx.timestamp),
          rates,
        );
        if (cad === null) {
          missingFxPerAcct.set(aid, (missingFxPerAcct.get(aid) ?? 0) + 1);
        } else {
          totalsExclCad.set(aid, (totalsExclCad.get(aid) ?? 0) + cad);
        }
      }
    }

    let grandTotalCad = 0;
    let totalMissingFx = 0;
    const accounts: Account[] = accts.map((a) => {
      const id = Number(a.id);
      const mfx = missingFxPerAcct.get(id) ?? 0;
      totalMissingFx += mfx;
      const cad = round2(totalsExclCad.get(id) ?? 0);
      grandTotalCad += cad;
      return {
        id,
        name: String(a.name),
        currency: String(a.currency),
        profile_id: a.profile_id !== null ? String(a.profile_id) : null,
        running_total: round2(totalsNative.get(id) ?? 0),
        running_total_with_exclusions: round2(totalsExclNative.get(id) ?? 0),
        running_total_with_exclusions_cad: cad,
        missing_fx_count: mfx,
      };
    });

    return {
      accounts,
      total_cad: round2(grandTotalCad),
      missing_fx_count: totalMissingFx,
    };
  }

  async getAccounts(): Promise<AccountsSummary> {
    const db = await this.getDb();
    return this.computeAccountsSummary(db);
  }

  async createAccount(payload: {
    name: string;
    currency: string;
    profile_id?: string | null;
  }): Promise<Account> {
    const db = await this.getDb();
    db.run('INSERT INTO accounts (name, currency, profile_id) VALUES (?, ?, ?)', [
      payload.name.trim(),
      payload.currency.trim().toUpperCase(),
      payload.profile_id ?? null,
    ]);
    const idRow = queryOne(db, 'SELECT last_insert_rowid() AS id');
    const newId = Number(idRow?.id ?? 0);
    await this.persist();
    const summary = this.computeAccountsSummary(db);
    const created = summary.accounts.find((a) => a.id === newId);
    if (!created) throw new Error('Failed to create account');
    return created;
  }

  async updateAccount(
    id: number,
    payload: { name?: string; currency?: string; profile_id?: string | null },
  ): Promise<Account> {
    const db = await this.getDb();
    const existing = queryOne(db, 'SELECT * FROM accounts WHERE id = ?', [id]);
    if (!existing) throw new Error('Account not found');
    const name = payload.name !== undefined ? payload.name.trim() : String(existing.name);
    const currency =
      payload.currency !== undefined
        ? payload.currency.trim().toUpperCase()
        : String(existing.currency);
    const profileId =
      'profile_id' in payload
        ? payload.profile_id ?? null
        : existing.profile_id !== null
          ? String(existing.profile_id)
          : null;
    db.run('UPDATE accounts SET name = ?, currency = ?, profile_id = ? WHERE id = ?', [
      name,
      currency,
      profileId,
      id,
    ]);
    await this.persist();
    const summary = this.computeAccountsSummary(db);
    const updated = summary.accounts.find((a) => a.id === id);
    if (!updated) throw new Error('Account not found');
    return updated;
  }

  async deleteAccount(id: number): Promise<void> {
    const db = await this.getDb();
    const countRow = queryOne(db, 'SELECT COUNT(*) AS cnt FROM transactions WHERE account_id = ?', [
      id,
    ]);
    if (Number(countRow?.cnt ?? 0) > 0) {
      throw new Error('Cannot delete account with existing transactions');
    }
    db.run('DELETE FROM accounts WHERE id = ?', [id]);
    await this.persist();
  }

  // --- Categories ---

  async getCategories(): Promise<Category[]> {
    const db = await this.getDb();
    const asOf = this.getAsOfDate(db);
    const monthPrefix = asOf.slice(0, 7);
    const rates = this.loadRateMap(db);

    const cats = queryAll(
      db,
      'SELECT id, name, monthly_limit FROM categories ORDER BY LOWER(name) ASC',
    );
    const counts = new Map<number, number>();
    for (const r of queryAll(
      db,
      'SELECT category_id, COUNT(*) AS cnt FROM transactions GROUP BY category_id',
    )) {
      counts.set(Number(r.category_id), Number(r.cnt));
    }

    const monthNet = new Map<number, number>();
    for (const tx of queryAll(
      db,
      `SELECT t.category_id, t.amount, t.timestamp, UPPER(a.currency) AS currency
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.exclude_from_report = 0 AND substr(t.timestamp, 1, 7) = ?`,
      [monthPrefix],
    )) {
      const cad = this.convertStrict(
        Number(tx.amount),
        String(tx.currency),
        String(tx.timestamp),
        rates,
      );
      if (cad === null) continue;
      const cid = Number(tx.category_id);
      monthNet.set(cid, (monthNet.get(cid) ?? 0) + cad);
    }

    return cats.map((c) => {
      const id = Number(c.id);
      const net = monthNet.get(id) ?? 0;
      return {
        id,
        name: String(c.name),
        monthly_limit: c.monthly_limit !== null ? Number(c.monthly_limit) : null,
        current_month_spent_cad: net < 0 ? round2(-net) : 0,
        transaction_count: counts.get(id) ?? 0,
      };
    });
  }

  async createCategory(payload: {
    name: string;
    monthly_limit?: number | null;
  }): Promise<Category> {
    const db = await this.getDb();
    try {
      db.run('INSERT INTO categories (name, monthly_limit) VALUES (?, ?)', [
        payload.name.trim(),
        payload.monthly_limit ?? null,
      ]);
    } catch {
      throw new Error(`Category '${payload.name}' already exists`);
    }
    const idRow = queryOne(db, 'SELECT last_insert_rowid() AS id');
    await this.persist();
    return {
      id: Number(idRow?.id ?? 0),
      name: payload.name.trim(),
      monthly_limit: payload.monthly_limit ?? null,
      current_month_spent_cad: 0,
      transaction_count: 0,
    };
  }

  async updateCategory(
    id: number,
    payload: { name?: string; monthly_limit?: number | null; clear_monthly_limit?: boolean },
  ): Promise<Category> {
    const db = await this.getDb();
    const row = queryOne(db, 'SELECT * FROM categories WHERE id = ?', [id]);
    if (!row) throw new Error('Category not found');
    const name = payload.name !== undefined ? payload.name.trim() : String(row.name);
    let limit: number | null;
    if (payload.clear_monthly_limit) {
      limit = null;
    } else if ('monthly_limit' in payload) {
      limit = payload.monthly_limit ?? null;
    } else {
      limit = row.monthly_limit !== null ? Number(row.monthly_limit) : null;
    }
    db.run('UPDATE categories SET name = ?, monthly_limit = ? WHERE id = ?', [name, limit, id]);
    await this.persist();
    const cats = await this.getCategories();
    const updated = cats.find((c) => c.id === id);
    if (!updated) throw new Error('Category not found');
    return updated;
  }

  async deleteCategory(id: number): Promise<void> {
    const db = await this.getDb();
    const countRow = queryOne(
      db,
      'SELECT COUNT(*) AS cnt FROM transactions WHERE category_id = ?',
      [id],
    );
    if (Number(countRow?.cnt ?? 0) > 0) {
      throw new Error('Cannot delete category with existing transactions');
    }
    db.run('DELETE FROM categories WHERE id = ?', [id]);
    await this.persist();
  }

  // --- Currencies ---

  async getCurrencies(): Promise<CurrenciesResponse> {
    const db = await this.getDb();
    const rates: ExchangeRate[] = queryAll(
      db,
      'SELECT date, UPPER(currency) AS currency, price_for_1_cad FROM exchange_rates ORDER BY date DESC, currency ASC',
    ).map((r) => ({
      date_currency: `${String(r.date)}${String(r.currency)}`,
      date: String(r.date),
      currency: String(r.currency),
      price_for_1_cad: Number(r.price_for_1_cad),
    }));

    const missing_rates: MissingExchangeRate[] = queryAll(
      db,
      `SELECT substr(t.timestamp, 1, 10) AS tx_date, UPPER(a.currency) AS currency, COUNT(*) AS tx_count
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       LEFT JOIN exchange_rates er
         ON er.date = substr(t.timestamp, 1, 10) AND UPPER(er.currency) = UPPER(a.currency)
       WHERE UPPER(a.currency) != ? AND er.price_for_1_cad IS NULL
       GROUP BY tx_date, UPPER(a.currency)
       ORDER BY tx_date DESC, currency ASC`,
      [BASE_CURRENCY],
    ).map((r) => ({
      date: String(r.tx_date),
      currency: String(r.currency),
      transaction_count: Number(r.tx_count),
    }));

    return { rates, missing_rates };
  }

  async upsertCurrency(payload: {
    date: string;
    currency: string;
    price_for_1_cad: number;
  }): Promise<ExchangeRate> {
    const curr = payload.currency.trim().toUpperCase();
    if (curr === BASE_CURRENCY) {
      throw new Error('Base currency CAD always has an implicit rate of 1.0');
    }
    const db = await this.getDb();
    db.run(
      `INSERT INTO exchange_rates (date, currency, price_for_1_cad)
       VALUES (?, ?, ?)
       ON CONFLICT(date, currency) DO UPDATE SET price_for_1_cad = excluded.price_for_1_cad`,
      [payload.date, curr, payload.price_for_1_cad],
    );
    await this.persist();
    return {
      date_currency: `${payload.date}${curr}`,
      date: payload.date,
      currency: curr,
      price_for_1_cad: payload.price_for_1_cad,
    };
  }

  async deleteCurrency(date: string, currency: string): Promise<void> {
    const db = await this.getDb();
    db.run('DELETE FROM exchange_rates WHERE date = ? AND UPPER(currency) = ?', [
      date,
      currency.trim().toUpperCase(),
    ]);
    await this.persist();
  }

  // --- Transactions ---

  private rowToTx(row: RowObj, rates: Map<string, number>): Transaction {
    const amount = Number(row.amount);
    const currency = String(row.account_currency);
    const ts = String(row.timestamp);
    const cad = this.convertStrict(amount, currency, ts, rates);
    return {
      id: Number(row.id),
      account_id: Number(row.account_id),
      account_name: String(row.account_name),
      account_currency: currency,
      amount: round2(amount),
      amount_cad: cad !== null ? round2(cad) : null,
      missing_fx: cad === null,
      timestamp: ts,
      category_id: Number(row.category_id),
      category_name: String(row.category_name),
      note: String(row.note ?? ''),
      exclude_from_report: Boolean(Number(row.exclude_from_report)),
      exclude_from_total: Boolean(Number(row.exclude_from_total)),
      receiver: String(row.receiver ?? ''),
    };
  }

  private fetchTxById(db: Database, id: number, rates: Map<string, number>): Transaction {
    const row = queryOne(
      db,
      `SELECT t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS account_currency,
              t.amount, t.timestamp, t.category_id, c.name AS category_name,
              t.note, t.exclude_from_report, t.exclude_from_total, t.receiver
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       WHERE t.id = ?`,
      [id],
    );
    if (!row) throw new Error('Transaction not found');
    return this.rowToTx(row, rates);
  }

  async getTransactions(params?: {
    account_id?: number;
    category_id?: number;
    date_from?: string;
    date_to?: string;
    search?: string;
    only_missing_fx?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<TransactionsPage> {
    const db = await this.getDb();
    const where: string[] = [];
    const bind: SqlValue[] = [];

    if (params?.account_id !== undefined) {
      where.push('t.account_id = ?');
      bind.push(params.account_id);
    }
    if (params?.category_id !== undefined) {
      where.push('t.category_id = ?');
      bind.push(params.category_id);
    }
    if (params?.date_from) {
      where.push('substr(t.timestamp, 1, 10) >= ?');
      bind.push(params.date_from);
    }
    if (params?.date_to) {
      where.push('substr(t.timestamp, 1, 10) <= ?');
      bind.push(params.date_to);
    }
    if (params?.search) {
      const like = `%${params.search.trim()}%`;
      where.push('(t.note LIKE ? OR t.receiver LIKE ? OR c.name LIKE ? OR a.name LIKE ?)');
      bind.push(like, like, like, like);
    }
    if (params?.only_missing_fx) {
      where.push(
        `UPPER(a.currency) != 'CAD' AND NOT EXISTS (
          SELECT 1 FROM exchange_rates er
          WHERE er.date = substr(t.timestamp, 1, 10) AND UPPER(er.currency) = UPPER(a.currency)
        )`,
      );
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const limit = params?.limit ?? 200;
    const offset = params?.offset ?? 0;

    const cntRow = queryOne(
      db,
      `SELECT COUNT(*) AS cnt
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       ${whereSql}`,
      bind,
    );
    const totalCount = Number(cntRow?.cnt ?? 0);

    const rows = queryAll(
      db,
      `SELECT t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS account_currency,
              t.amount, t.timestamp, t.category_id, c.name AS category_name,
              t.note, t.exclude_from_report, t.exclude_from_total, t.receiver
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       ${whereSql}
       ORDER BY t.timestamp DESC, t.id DESC
       LIMIT ? OFFSET ?`,
      [...bind, limit, offset],
    );

    const rates = this.loadRateMap(db);
    return {
      items: rows.map((r) => this.rowToTx(r, rates)),
      total_count: totalCount,
      limit,
      offset,
    };
  }

  async createTransaction(payload: {
    account_id: number;
    amount: number;
    timestamp: string;
    category_id: number;
    note?: string;
    exclude_from_report?: boolean;
    exclude_from_total?: boolean;
    receiver?: string;
  }): Promise<Transaction> {
    const db = await this.getDb();
    db.run(
      `INSERT INTO transactions (
         account_id, amount, timestamp, category_id,
         note, exclude_from_report, exclude_from_total, receiver
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        payload.account_id,
        payload.amount,
        normalizeTimestamp(payload.timestamp),
        payload.category_id,
        payload.note ?? '',
        payload.exclude_from_report ? 1 : 0,
        payload.exclude_from_total ? 1 : 0,
        payload.receiver ?? '',
      ],
    );
    const idRow = queryOne(db, 'SELECT last_insert_rowid() AS id');
    await this.persist();
    return this.fetchTxById(db, Number(idRow?.id ?? 0), this.loadRateMap(db));
  }

  async createTransfer(payload: {
    from_account_id: number;
    to_account_id: number;
    from_amount: number;
    to_amount: number;
    timestamp: string;
    category_id: number;
    note?: string;
    exclude_from_report?: boolean;
  }): Promise<Transaction[]> {
    if (payload.from_account_id === payload.to_account_id) {
      throw new Error('Source and destination accounts must differ');
    }
    const db = await this.getDb();
    const fromAcct = queryOne(db, 'SELECT name FROM accounts WHERE id = ?', [
      payload.from_account_id,
    ]);
    const toAcct = queryOne(db, 'SELECT name FROM accounts WHERE id = ?', [payload.to_account_id]);
    if (!fromAcct || !toAcct) throw new Error('Account not found');

    const ts = normalizeTimestamp(payload.timestamp);
    const excl = (payload.exclude_from_report ?? true) ? 1 : 0;

    db.run(
      `INSERT INTO transactions (account_id, amount, timestamp, category_id, note, exclude_from_report, exclude_from_total, receiver)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        payload.from_account_id,
        -Math.abs(payload.from_amount),
        ts,
        payload.category_id,
        payload.note || `Transferred to ${String(toAcct.name)}`,
        excl,
        String(toAcct.name),
      ],
    );
    const id1 = Number(queryOne(db, 'SELECT last_insert_rowid() AS id')?.id ?? 0);

    db.run(
      `INSERT INTO transactions (account_id, amount, timestamp, category_id, note, exclude_from_report, exclude_from_total, receiver)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [
        payload.to_account_id,
        Math.abs(payload.to_amount),
        ts,
        payload.category_id,
        payload.note || `Received from ${String(fromAcct.name)}`,
        excl,
        String(fromAcct.name),
      ],
    );
    const id2 = Number(queryOne(db, 'SELECT last_insert_rowid() AS id')?.id ?? 0);

    await this.persist();
    const rates = this.loadRateMap(db);
    return [this.fetchTxById(db, id1, rates), this.fetchTxById(db, id2, rates)];
  }

  async updateTransaction(
    id: number,
    payload: Partial<{
      account_id: number;
      amount: number;
      timestamp: string;
      category_id: number;
      note: string;
      exclude_from_report: boolean;
      exclude_from_total: boolean;
      receiver: string;
    }>,
  ): Promise<Transaction> {
    const db = await this.getDb();
    const row = queryOne(db, 'SELECT * FROM transactions WHERE id = ?', [id]);
    if (!row) throw new Error('Transaction not found');

    db.run(
      `UPDATE transactions
       SET account_id = ?, amount = ?, timestamp = ?, category_id = ?,
           note = ?, exclude_from_report = ?, exclude_from_total = ?, receiver = ?
       WHERE id = ?`,
      [
        payload.account_id ?? Number(row.account_id),
        payload.amount ?? Number(row.amount),
        payload.timestamp ? normalizeTimestamp(payload.timestamp) : String(row.timestamp),
        payload.category_id ?? Number(row.category_id),
        payload.note ?? String(row.note ?? ''),
        payload.exclude_from_report !== undefined
          ? payload.exclude_from_report
            ? 1
            : 0
          : Number(row.exclude_from_report),
        payload.exclude_from_total !== undefined
          ? payload.exclude_from_total
            ? 1
            : 0
          : Number(row.exclude_from_total),
        payload.receiver ?? String(row.receiver ?? ''),
        id,
      ],
    );
    await this.persist();
    return this.fetchTxById(db, id, this.loadRateMap(db));
  }

  async deleteTransaction(id: number): Promise<void> {
    const db = await this.getDb();
    db.run('DELETE FROM transactions WHERE id = ?', [id]);
    await this.persist();
  }

  // --- Settings & Dashboard ---

  private readSettings(db: Database): AppSettings {
    const raw = new Map<string, string>();
    for (const r of queryAll(db, 'SELECT key, value FROM settings')) {
      raw.set(String(r.key), String(r.value));
    }
    return {
      custom_range_start: raw.get('custom_range_start') ?? DEFAULT_SETTINGS.custom_range_start,
      custom_range_end: raw.get('custom_range_end') ?? DEFAULT_SETTINGS.custom_range_end,
      category_breakdown_from:
        raw.get('category_breakdown_from') ?? DEFAULT_SETTINGS.category_breakdown_from,
      category_breakdown_to:
        raw.get('category_breakdown_to') ?? DEFAULT_SETTINGS.category_breakdown_to,
      monthly_chart_months: Number(
        raw.get('monthly_chart_months') ?? DEFAULT_SETTINGS.monthly_chart_months,
      ),
      monthly_chart_min_cutoff: Number(
        raw.get('monthly_chart_min_cutoff') ?? DEFAULT_SETTINGS.monthly_chart_min_cutoff,
      ),
    };
  }

  async getSettings(): Promise<AppSettings> {
    const db = await this.getDb();
    return this.readSettings(db);
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const db = await this.getDb();
    const pairs: Array<[string, string]> = [];
    if (patch.custom_range_start !== undefined)
      pairs.push(['custom_range_start', patch.custom_range_start]);
    if (patch.custom_range_end !== undefined)
      pairs.push(['custom_range_end', patch.custom_range_end]);
    if (patch.category_breakdown_from !== undefined)
      pairs.push(['category_breakdown_from', patch.category_breakdown_from]);
    if (patch.category_breakdown_to !== undefined)
      pairs.push(['category_breakdown_to', patch.category_breakdown_to]);
    if (patch.monthly_chart_months !== undefined)
      pairs.push(['monthly_chart_months', String(patch.monthly_chart_months)]);
    if (patch.monthly_chart_min_cutoff !== undefined)
      pairs.push(['monthly_chart_min_cutoff', String(patch.monthly_chart_min_cutoff)]);

    for (const [k, v] of pairs) {
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        [k, v],
      );
    }
    await this.persist();
    return this.readSettings(db);
  }

  private computeAccumulated(
    db: Database,
    startDate: string,
    endDate: string,
    rates: Map<string, number>,
  ): AccumulatedSeries {
    const rows = queryAll(
      db,
      `SELECT t.amount, t.timestamp, UPPER(a.currency) AS currency
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       WHERE t.exclude_from_report = 0
         AND substr(t.timestamp, 1, 10) >= ?
         AND substr(t.timestamp, 1, 10) <= ?
       ORDER BY t.timestamp ASC, t.id ASC`,
      [startDate, endDate],
    );

    let cumIncome = 0;
    let cumSpending = 0;
    let prevIncome = 0;
    let prevSpending = 0;
    let missingFx = 0;
    const points: AccumulatedPoint[] = [];

    for (const r of rows) {
      const cad = this.convertStrict(
        Number(r.amount),
        String(r.currency),
        String(r.timestamp),
        rates,
      );
      if (cad === null) {
        missingFx++;
        continue;
      }
      if (cad > 0) cumIncome += cad;
      else if (cad < 0) cumSpending += Math.abs(cad);

      const incPt = cumIncome !== prevIncome ? round2(cumIncome) : null;
      const spdPt = cumSpending !== prevSpending ? round2(cumSpending) : null;
      prevIncome = cumIncome;
      prevSpending = cumSpending;

      const ts = String(r.timestamp);
      points.push({
        timestamp: ts,
        date: ts.slice(0, 10),
        income: incPt,
        spending: spdPt,
        income_running: round2(cumIncome),
        spending_running: round2(cumSpending),
        profit: round2(cumIncome - cumSpending),
      });
    }

    return {
      start_date: startDate,
      end_date: endDate,
      total_income: round2(cumIncome),
      total_spending: round2(cumSpending),
      net_profit: round2(cumIncome - cumSpending),
      missing_fx_count: missingFx,
      points,
    };
  }

  async getDashboard(): Promise<DashboardData> {
    const db = await this.getDb();
    const rates = this.loadRateMap(db);
    const settings = this.readSettings(db);
    const asOfIso = this.getAsOfDate(db);
    const today = parseIsoDate(asOfIso);
    const accountsSummary = this.computeAccountsSummary(db);

    // Monday of current week (UTC weekday: Mon=0..Sun=6)
    const weekdayMon0 = (today.getUTCDay() + 6) % 7;
    const monday = new Date(today.getTime() - weekdayMon0 * 86_400_000);
    const mondayTs = `${formatIsoDate(monday)} 00:00:00`;

    const weekly_transactions: WeeklyTransaction[] = queryAll(
      db,
      `SELECT t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS currency,
              t.amount, t.timestamp, c.name AS category_name, t.note, t.receiver
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       WHERE t.timestamp >= ?
       ORDER BY t.timestamp DESC, t.id DESC`,
      [mondayTs],
    ).map((r) => {
      const cad = this.convertStrict(
        Number(r.amount),
        String(r.currency),
        String(r.timestamp),
        rates,
      );
      return {
        id: Number(r.id),
        account_id: Number(r.account_id),
        account_name: String(r.account_name),
        amount: round2(Number(r.amount)),
        amount_cad: cad !== null ? round2(cad) : null,
        currency: String(r.currency),
        timestamp: String(r.timestamp),
        category_name: String(r.category_name),
        note: String(r.note ?? ''),
        receiver: String(r.receiver ?? ''),
        missing_fx: cad === null,
      };
    });

    // Budget trackers
    const thisMonthStart = monthStartIso(today);
    const thisMonthEnd = monthEndIso(today);
    const budgetCats = queryAll(
      db,
      `SELECT id, name, monthly_limit FROM categories
       WHERE monthly_limit IS NOT NULL AND monthly_limit > 0
       ORDER BY CASE WHEN LOWER(name) = 'groceries' THEN 0 ELSE 1 END, LOWER(name) ASC`,
    );
    const budget_trackers: BudgetTracker[] = budgetCats.map((cat) => {
      const cid = Number(cat.id);
      const limit = Number(cat.monthly_limit);
      const txs = queryAll(
        db,
        `SELECT t.amount, t.timestamp, UPPER(a.currency) AS currency
         FROM transactions t
         JOIN accounts a ON a.id = t.account_id
         WHERE t.category_id = ? AND t.exclude_from_report = 0
           AND substr(t.timestamp, 1, 10) >= ? AND substr(t.timestamp, 1, 10) <= ?
         ORDER BY t.timestamp ASC, t.id ASC`,
        [cid, thisMonthStart, thisMonthEnd],
      );
      let cum = 0;
      const points: BudgetLimitPoint[] = [];
      for (const tx of txs) {
        const cad = this.convertStrict(
          Number(tx.amount),
          String(tx.currency),
          String(tx.timestamp),
          rates,
        );
        if (cad === null) continue;
        cum += -cad;
        const ts = String(tx.timestamp);
        points.push({
          timestamp: ts,
          date: ts.slice(0, 10),
          cumulative_spent: round2(cum),
          limit: round2(limit),
        });
      }
      const totalSpent = round2(cum);
      return {
        category_id: cid,
        category_name: String(cat.name),
        monthly_limit: round2(limit),
        total_spent: totalSpent,
        percent_used: limit > 0 ? Math.round((totalSpent / limit) * 1000) / 10 : 0,
        points,
      };
    });

    // Accumulated charts
    const prevAnchor = shiftMonth(today, -1);
    const this_month = this.computeAccumulated(db, thisMonthStart, thisMonthEnd, rates);
    const last_month = this.computeAccumulated(
      db,
      monthStartIso(prevAnchor),
      monthEndIso(prevAnchor),
      rates,
    );
    const custom_range = this.computeAccumulated(
      db,
      settings.custom_range_start,
      settings.custom_range_end || asOfIso,
      rates,
    );

    // Per-category breakdown
    const catRows = queryAll(
      db,
      `SELECT t.category_id, c.name AS category_name, t.amount, t.timestamp, UPPER(a.currency) AS currency
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       WHERE t.exclude_from_report = 0
         AND substr(t.timestamp, 1, 10) >= ? AND substr(t.timestamp, 1, 10) <= ?`,
      [settings.category_breakdown_from, settings.category_breakdown_to],
    );
    const catSums = new Map<number, number>();
    const catNames = new Map<number, string>();
    let catMissingFx = 0;
    for (const r of catRows) {
      const cad = this.convertStrict(
        Number(r.amount),
        String(r.currency),
        String(r.timestamp),
        rates,
      );
      if (cad === null) {
        catMissingFx++;
        continue;
      }
      const cid = Number(r.category_id);
      catNames.set(cid, String(r.category_name));
      catSums.set(cid, (catSums.get(cid) ?? 0) + cad);
    }
    const expEntries = [...catSums.entries()]
      .filter(([, net]) => net < -1e-9)
      .map(([cid, net]) => ({ cid, name: catNames.get(cid) ?? '', spend: Math.abs(net) }))
      .sort((a, b) => b.spend - a.spend);
    const totalCatSpend = expEntries.reduce((acc, e) => acc + e.spend, 0);
    const breakdownItems: CategoryBreakdownItem[] = expEntries.map((e) => ({
      category_id: e.cid,
      category_name: e.name,
      amount_cad: round2(e.spend),
      percentage: totalCatSpend > 0 ? Math.round((e.spend / totalCatSpend) * 1000) / 10 : 0,
    }));
    const category_breakdown: CategoryBreakdown = {
      from_date: settings.category_breakdown_from,
      to_date: settings.category_breakdown_to,
      total_spending: round2(totalCatSpend),
      missing_fx_count: catMissingFx,
      items: breakdownItems,
    };

    // Monthly spending by category
    const numMonths = settings.monthly_chart_months;
    const minCutoff = settings.monthly_chart_min_cutoff;
    const monthStarts: Date[] = [];
    for (let i = numMonths - 1; i >= 0; i--) {
      monthStarts.push(shiftMonth(today, -i));
    }
    const monthKeys = monthStarts.map((d) => formatIsoDate(d).slice(0, 7));
    const monthLabels = monthStarts.map(formatMonthLabel);
    const monthIdxMap = new Map(monthKeys.map((k, idx) => [k, idx]));

    const monthlyRows = queryAll(
      db,
      `SELECT t.category_id, c.name AS category_name, t.amount, t.timestamp, UPPER(a.currency) AS currency
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       WHERE t.exclude_from_report = 0
         AND substr(t.timestamp, 1, 10) >= ? AND substr(t.timestamp, 1, 10) <= ?`,
      [formatIsoDate(monthStarts[0]), monthEndIso(monthStarts[monthStarts.length - 1])],
    );
    const netByCat = new Map<number, number[]>();
    const mCatNames = new Map<number, string>();
    let monthlyMissingFx = 0;

    for (const r of monthlyRows) {
      const mIdx = monthIdxMap.get(String(r.timestamp).slice(0, 7));
      if (mIdx === undefined) continue;
      const cad = this.convertStrict(
        Number(r.amount),
        String(r.currency),
        String(r.timestamp),
        rates,
      );
      if (cad === null) {
        monthlyMissingFx++;
        continue;
      }
      const cid = Number(r.category_id);
      if (!netByCat.has(cid)) {
        netByCat.set(cid, new Array<number>(numMonths).fill(0));
        mCatNames.set(cid, String(r.category_name));
      }
      netByCat.get(cid)![mIdx] += cad;
    }

    const monthlySeries: MonthlyCategorySeries[] = [];
    for (const [cid, nets] of netByCat.entries()) {
      const values = nets.map((v) => (v < 0 && -v > minCutoff ? round2(-v) : 0));
      const total = round2(values.reduce((a, b) => a + b, 0));
      if (total > 0) {
        monthlySeries.push({
          category_id: cid,
          category_name: mCatNames.get(cid) ?? '',
          values,
          total,
        });
      }
    }
    monthlySeries.sort((a, b) => b.total - a.total);

    const monthly_by_category: MonthlyCategoryBreakdown = {
      months: monthLabels,
      month_keys: monthKeys,
      num_months: numMonths,
      min_cutoff: minCutoff,
      missing_fx_count: monthlyMissingFx,
      series: monthlySeries,
    };

    return {
      as_of_date: asOfIso,
      net_worth_cad: accountsSummary.total_cad,
      accounts_missing_fx_count: accountsSummary.missing_fx_count,
      weekly_transactions,
      budget_trackers,
      this_month,
      last_month,
      custom_range,
      category_breakdown,
      monthly_by_category,
    };
  }

  // --- CSV Import & Local Exports ---

  private parseCsvLines(text: string): { delimiter: string; headers: string[]; rows: Array<Record<string, string>> } {
    const cleaned = text.replace(/^\uFEFF/, '');
    const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return { delimiter: ',', headers: [], rows: [] };
    const headerLine = lines[0];
    const delim = headerLine.includes(';') && !headerLine.includes(',') ? ';' : headerLine.includes('\t') ? '\t' : ',';

    const splitLine = (line: string): string[] => {
      const cols: string[] = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delim && !inQuotes) {
          cols.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      cols.push(cur.trim());
      return cols;
    };

    const headers = splitLine(headerLine);
    const rows = lines.slice(1).map((line) => {
      const vals = splitLine(line);
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = vals[idx] ?? '';
      });
      return obj;
    });
    return { delimiter: delim, headers, rows };
  }

  async previewCsv(file: File): Promise<CsvPreview> {
    const text = await file.text();
    const { delimiter, headers, rows } = this.parseCsvLines(text);
    return {
      headers,
      total_rows: rows.length,
      sample_rows: rows.slice(0, 10),
      detected_delimiter: delimiter,
    };
  }

  async importCsv(file: File, mapping: CsvColumnMapping): Promise<CsvImportResult> {
    const db = await this.getDb();
    const text = await file.text();
    const { rows } = this.parseCsvLines(text);

    const catByName = new Map<string, number>();
    for (const c of queryAll(db, 'SELECT id, name FROM categories')) {
      catByName.set(String(c.name).trim().toLowerCase(), Number(c.id));
    }

    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];

    rows.forEach((row, idx) => {
      const dateRaw = (row[mapping.date_column] ?? '').trim();
      const amtRaw = (row[mapping.amount_column] ?? '').replace(/[$,\s]/g, '');
      if (!dateRaw && !amtRaw) return;
      const dateMatch = dateRaw.match(/^(\d{4}-\d{2}-\d{2})([ T]\d{2}:\d{2}:\d{2})?/);
      const amountNum = Number.parseFloat(amtRaw);
      if (!dateMatch || !Number.isFinite(amountNum)) {
        errors.push(`Row ${idx + 2}: invalid date or amount`);
        return;
      }
      const ts = normalizeTimestamp(dateMatch[0]);
      const amount = mapping.invert_sign ? -amountNum : amountNum;
      const receiver = mapping.receiver_column ? row[mapping.receiver_column] ?? '' : '';
      const note = mapping.note_column ? row[mapping.note_column] ?? '' : '';
      let cid = mapping.default_category_id;
      if (mapping.category_column) {
        const mapped = catByName.get((row[mapping.category_column] ?? '').trim().toLowerCase());
        if (mapped !== undefined) cid = mapped;
      }

      if (mapping.skip_duplicates) {
        const dup = queryOne(
          db,
          `SELECT id FROM transactions
           WHERE account_id = ? AND ABS(amount - ?) < 0.005
             AND substr(timestamp, 1, 10) = ? AND receiver = ? AND note = ?
           LIMIT 1`,
          [mapping.default_account_id, amount, ts.slice(0, 10), receiver, note],
        );
        if (dup) {
          skipped++;
          return;
        }
      }

      db.run(
        `INSERT INTO transactions (account_id, amount, timestamp, category_id, note, exclude_from_report, exclude_from_total, receiver)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
        [mapping.default_account_id, amount, ts, cid, note, receiver],
      );
      imported++;
    });

    await this.persist();
    return { imported_count: imported, skipped_duplicates: skipped, error_rows: errors };
  }

  async exportSqliteBytes(): Promise<Uint8Array> {
    const db = await this.getDb();
    return db.export();
  }

  async exportCsvText(): Promise<string> {
    const db = await this.getDb();
    const rates = this.loadRateMap(db);
    const rows = queryAll(
      db,
      `SELECT t.id, t.account_id, a.name AS account_name, UPPER(a.currency) AS currency,
              t.amount, t.timestamp, t.category_id, c.name AS category_name,
              t.receiver, t.note, t.exclude_from_report, t.exclude_from_total
       FROM transactions t
       JOIN accounts a ON a.id = t.account_id
       JOIN categories c ON c.id = t.category_id
       ORDER BY t.timestamp ASC, t.id ASC`,
    );
    const esc = (v: string) =>
      v.includes(',') || v.includes('"') || v.includes('\n') ? `"${v.replace(/"/g, '""')}"` : v;
    const lines = [
      'ID,AccountID,Account,Currency,Amount,Amount CAD,Timestamp,CategoryID,Category,Receiver,Note,Exclude from report,Exclude from total',
    ];
    for (const r of rows) {
      const cad = this.convertStrict(
        Number(r.amount),
        String(r.currency),
        String(r.timestamp),
        rates,
      );
      lines.push(
        [
          String(r.id),
          String(r.account_id),
          esc(String(r.account_name)),
          String(r.currency),
          Number(r.amount).toFixed(2),
          cad !== null ? cad.toFixed(2) : '',
          String(r.timestamp),
          String(r.category_id),
          esc(String(r.category_name)),
          esc(String(r.receiver ?? '')),
          esc(String(r.note ?? '')),
          Number(r.exclude_from_report) ? 'true' : '',
          Number(r.exclude_from_total) ? 'true' : '',
        ].join(','),
      );
    }
    return lines.join('\n') + '\n';
  }
}

export const wasmBackend = new WasmFinanceBackend();
