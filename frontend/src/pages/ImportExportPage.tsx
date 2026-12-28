import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Upload,
} from 'lucide-react';
import { api, IS_DEMO_MODE } from '../api/client';
import type {
  Account,
  Category,
  CsvImportResult,
  CsvPreview,
  XlsmImportResult,
  XlsmPreview,
} from '../types/finance';

interface ImportExportPageProps {
  accounts: Account[];
  categories: Category[];
  onImported: () => Promise<void>;
  onReviewImport: (batchId: number) => void;
}

export function ImportExportPage({
  accounts,
  categories,
  onImported,
  onReviewImport,
}: ImportExportPageProps) {
  // Bank statement importer state (uncommitted batch reviewed in a modal)
  const [bankAccountId, setBankAccountId] = useState<number>(accounts[0]?.id ?? 0);
  const [bankDefaultCatId, setBankDefaultCatId] = useState<number>(0);
  const [bankFile, setBankFile] = useState<File | null>(null);
  const [bankError, setBankError] = useState<string | null>(null);
  const [bankBusy, setBankBusy] = useState(false);

  // XLSM importer state
  const [xlsmFile, setXlsmFile] = useState<File | null>(null);
  const [xlsmPreview, setXlsmPreview] = useState<XlsmPreview | null>(null);
  const [xlsmMode, setXlsmMode] = useState<'replace' | 'append'>('replace');
  const [createPlaceholders, setCreatePlaceholders] = useState(true);
  const [xlsmResult, setXlsmResult] = useState<XlsmImportResult | null>(null);
  const [xlsmError, setXlsmError] = useState<string | null>(null);
  const [xlsmBusy, setXlsmBusy] = useState(false);

  // CSV importer state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [csvDateCol, setCsvDateCol] = useState('');
  const [csvAmountCol, setCsvAmountCol] = useState('');
  const [csvReceiverCol, setCsvReceiverCol] = useState('');
  const [csvNoteCol, setCsvNoteCol] = useState('');
  const [csvCategoryCol, setCsvCategoryCol] = useState('');
  const [csvInvertSign, setCsvInvertSign] = useState(false);
  const [csvAccountId, setCsvAccountId] = useState<number>(accounts[0]?.id ?? 0);
  const [csvDefaultCatId, setCsvDefaultCatId] = useState<number>(categories[0]?.id ?? 0);
  const [csvResult, setCsvResult] = useState<CsvImportResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  async function handleProcessBankCsv() {
    const accountId = bankAccountId || accounts[0]?.id;
    if (!bankFile || !accountId) return;
    setBankBusy(true);
    setBankError(null);
    try {
      const batch = await api.createImport(bankFile, accountId, bankDefaultCatId || null);
      setBankFile(null);
      onReviewImport(batch.id);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Failed to process CSV');
    } finally {
      setBankBusy(false);
    }
  }

  async function handleSelectXlsm(file: File | null) {
    setXlsmFile(file);
    setXlsmPreview(null);
    setXlsmResult(null);
    setXlsmError(null);
    if (!file) return;
    setXlsmBusy(true);
    try {
      const prev = await api.previewXlsm(file);
      setXlsmPreview(prev);
    } catch (err) {
      setXlsmError(err instanceof Error ? err.message : 'Failed to parse workbook');
    } finally {
      setXlsmBusy(false);
    }
  }

  async function handleCommitXlsm() {
    if (!xlsmFile) return;
    setXlsmBusy(true);
    setXlsmError(null);
    try {
      const res = await api.importXlsm(xlsmFile, xlsmMode, createPlaceholders);
      setXlsmResult(res);
      await onImported();
    } catch (err) {
      setXlsmError(err instanceof Error ? err.message : 'Failed to import workbook');
    } finally {
      setXlsmBusy(false);
    }
  }

  async function handleSelectCsv(file: File | null) {
    setCsvFile(file);
    setCsvPreview(null);
    setCsvResult(null);
    setCsvError(null);
    if (!file) return;
    setCsvBusy(true);
    try {
      const prev = await api.previewCsv(file);
      setCsvPreview(prev);
      const findCol = (patterns: string[]) =>
        prev.headers.find((h) => patterns.some((p) => h.toLowerCase().includes(p))) ?? '';
      setCsvDateCol(findCol(['date', 'time', 'posted']) || prev.headers[0] || '');
      setCsvAmountCol(findCol(['amount', 'cad', 'value', 'debit']) || prev.headers[1] || '');
      setCsvReceiverCol(findCol(['description', 'merchant', 'payee', 'receiver', 'name']));
      setCsvNoteCol(findCol(['note', 'memo', 'details']));
      setCsvCategoryCol(findCol(['category']));
      if (!csvAccountId && accounts[0]) setCsvAccountId(accounts[0].id);
      if (!csvDefaultCatId && categories[0]) setCsvDefaultCatId(categories[0].id);
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to preview CSV');
    } finally {
      setCsvBusy(false);
    }
  }

  async function handleCommitCsv() {
    if (!csvFile || !csvDateCol || !csvAmountCol) return;
    setCsvBusy(true);
    setCsvError(null);
    try {
      const res = await api.importCsv(csvFile, {
        date_column: csvDateCol,
        amount_column: csvAmountCol,
        receiver_column: csvReceiverCol || null,
        note_column: csvNoteCol || null,
        category_column: csvCategoryCol || null,
        invert_sign: csvInvertSign,
        date_format: '',
        default_account_id: csvAccountId || accounts[0]?.id || 1,
        default_category_id: csvDefaultCatId || categories[0]?.id || 1,
        skip_duplicates: true,
      });
      setCsvResult(res);
      await onImported();
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to import CSV');
    } finally {
      setCsvBusy(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="io-page">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Import &amp; Export</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Load your historical .xlsm workbook, import bank CSV statements, or download your local
          SQLite database.
        </p>
      </div>

      {/* 1. Historical Excel (.xlsm / .xlsx) Import */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2.5">
          <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
          <div>
            <h3 className="text-base font-semibold">Import Excel Workbook (.xlsm / .xlsx)</h3>
            <p className="text-xs text-slate-500">
              Reads Accounts, Categories, Currencies, and Transactions (with HH:MM:SS timestamps) and
              previews warnings before committing.
            </p>
          </div>
        </div>

        <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-6 text-center transition hover:border-emerald-400 hover:bg-emerald-50/30 dark:border-slate-700 dark:bg-slate-950">
          <Upload className="mb-2 h-6 w-6 text-slate-400" />
          <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {xlsmFile ? xlsmFile.name : 'Choose your .xlsm or .xlsx workbook'}
          </span>
          <span className="mt-0.5 text-xs text-slate-400">
            Processed 100% locally in your container
          </span>
          <input
            type="file"
            accept=".xlsm,.xlsx"
            data-testid="xlsm-file-input"
            className="hidden"
            onChange={(e) => void handleSelectXlsm(e.target.files?.[0] ?? null)}
          />
        </label>

        {xlsmError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {xlsmError}
          </div>
        )}

        {xlsmPreview && (
          <div className="mt-4 space-y-3" data-testid="xlsm-preview">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <div className="text-xs text-slate-500">Accounts</div>
                <div className="text-xl font-bold tabular-nums">{xlsmPreview.accounts_count}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <div className="text-xs text-slate-500">Categories</div>
                <div className="text-xl font-bold tabular-nums">{xlsmPreview.categories_count}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <div className="text-xs text-slate-500">Exchange Rates</div>
                <div className="text-xl font-bold tabular-nums">{xlsmPreview.currencies_count}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-950">
                <div className="text-xs text-slate-500">Transactions</div>
                <div className="text-xl font-bold tabular-nums">
                  {xlsmPreview.transactions_count}
                </div>
              </div>
            </div>

            {xlsmPreview.warnings.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Validation Notices
                </div>
                <ul className="list-disc space-y-0.5 pl-4">
                  {xlsmPreview.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="xlsmMode"
                    checked={xlsmMode === 'replace'}
                    onChange={() => setXlsmMode('replace')}
                  />
                  Replace existing database (recommended for initial migration)
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="xlsmMode"
                    checked={xlsmMode === 'append'}
                    onChange={() => setXlsmMode('append')}
                  />
                  Append transactions
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={createPlaceholders}
                    onChange={(e) => setCreatePlaceholders(e.target.checked)}
                  />
                  Create placeholder accounts for orphaned IDs
                </label>
              </div>
              <button
                type="button"
                data-testid="xlsm-import-btn"
                disabled={xlsmBusy}
                onClick={() => void handleCommitXlsm()}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {xlsmBusy ? 'Importing...' : 'Commit Import'}
              </button>
            </div>
          </div>
        )}

        {xlsmResult && (
          <div
            data-testid="xlsm-import-result"
            className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Imported {xlsmResult.accounts_imported} accounts, {xlsmResult.categories_imported}{' '}
            categories, {xlsmResult.currencies_imported} FX rates, and{' '}
            {xlsmResult.transactions_imported} transactions.
          </div>
        )}
      </section>

      {/* 2. Bank statement CSV -> uncommitted batch -> review modal */}
      <section
        data-testid="bank-import-section"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="mb-3 flex items-center gap-2.5">
          <Landmark className="h-5 w-5 text-blue-600" />
          <div>
            <h3 className="text-base font-semibold">Import Bank Statement</h3>
            <p className="text-xs text-slate-500">
              Headerless CSV: date (YYYY-MM-DD), description, money out, money in, balance. Rows
              are staged for review and only hit your ledger when you commit.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
          <label>
            <span className="mb-1 block font-medium text-slate-500">Account</span>
            <select
              data-testid="bank-import-account"
              value={bankAccountId || accounts[0]?.id || 0}
              onChange={(e) => setBankAccountId(Number(e.target.value))}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium text-slate-500">Default category (opt)</span>
            <select
              value={bankDefaultCatId}
              onChange={(e) => setBankDefaultCatId(Number(e.target.value))}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value={0}>Leave uncategorized</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block font-medium text-slate-500">CSV file</span>
            <input
              type="file"
              accept=".csv,text/csv"
              data-testid="bank-import-file"
              onChange={(e) => {
                setBankFile(e.target.files?.[0] ?? null);
                setBankError(null);
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-300 dark:file:bg-slate-800 dark:file:text-slate-200"
            />
          </label>
          <button
            type="button"
            data-testid="bank-import-process"
            disabled={bankBusy || !bankFile || accounts.length === 0}
            onClick={() => void handleProcessBankCsv()}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {bankBusy ? 'Processing...' : 'Process & Review'}
          </button>
        </div>
        {bankError && (
          <p className="mt-2 text-sm text-rose-600" data-testid="bank-import-error">
            {bankError}
          </p>
        )}
      </section>

      {/* 3. Generic CSV Import (column mapping) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2.5">
          <FileText className="h-5 w-5 text-blue-600" />
          <div>
            <h3 className="text-base font-semibold">Import CSV with Column Mapping</h3>
            <p className="text-xs text-slate-500">
              Map columns from any bank statement CSV with automatic duplicate skipping.
            </p>
          </div>
        </div>

        <input
          type="file"
          accept=".csv,text/csv"
          data-testid="csv-file-input"
          onChange={(e) => void handleSelectCsv(e.target.files?.[0] ?? null)}
          className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3.5 file:py-2 file:text-sm file:font-medium file:text-slate-700 hover:file:bg-slate-200 dark:text-slate-300 dark:file:bg-slate-800 dark:file:text-slate-200"
        />

        {csvError && <p className="mt-2 text-sm text-rose-600">{csvError}</p>}

        {csvPreview && (
          <div className="mt-4 space-y-3" data-testid="csv-preview">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              <label>
                <span className="mb-1 block font-medium text-slate-500">Date column</span>
                <select
                  value={csvDateCol}
                  onChange={(e) => setCsvDateCol(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {csvPreview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-medium text-slate-500">Amount column</span>
                <select
                  value={csvAmountCol}
                  onChange={(e) => setCsvAmountCol(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {csvPreview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-medium text-slate-500">Receiver (opt)</span>
                <select
                  value={csvReceiverCol}
                  onChange={(e) => setCsvReceiverCol(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">None</option>
                  {csvPreview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-medium text-slate-500">Note (opt)</span>
                <select
                  value={csvNoteCol}
                  onChange={(e) => setCsvNoteCol(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">None</option>
                  {csvPreview.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-medium text-slate-500">Target Account</span>
                <select
                  value={csvAccountId}
                  onChange={(e) => setCsvAccountId(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block font-medium text-slate-500">Default Category</span>
                <select
                  value={csvDefaultCatId}
                  onChange={(e) => setCsvDefaultCatId(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={csvInvertSign}
                  onChange={(e) => setCsvInvertSign(e.target.checked)}
                />
                Invert sign (e.g., if bank exports purchases as positive numbers)
              </label>
              <button
                type="button"
                data-testid="csv-import-btn"
                disabled={csvBusy || accounts.length === 0 || categories.length === 0}
                onClick={() => void handleCommitCsv()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Import {csvPreview.total_rows} Rows
              </button>
            </div>
          </div>
        )}

        {csvResult && (
          <div
            data-testid="csv-import-result"
            className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
          >
            Imported {csvResult.imported_count} row(s), skipped {csvResult.skipped_duplicates}{' '}
            duplicate(s).
          </div>
        )}
      </section>

      {/* 4. Local Backup & Export */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2.5">
          <Database className="h-5 w-5 text-slate-600 dark:text-slate-300" />
          <div>
            <h3 className="text-base font-semibold">Backup &amp; Export</h3>
            <p className="text-xs text-slate-500">
              Download your full SQLite database file or export all transactions as CSV anytime.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          {IS_DEMO_MODE ? (
            <>
              <button
                type="button"
                data-testid="export-sqlite-btn"
                onClick={() => void api.downloadSqliteDemo()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-4 w-4 text-emerald-600" />
                Download SQLite (.db)
              </button>
              <button
                type="button"
                data-testid="export-csv-btn"
                onClick={() => void api.downloadCsvDemo()}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-4 w-4 text-blue-600" />
                Export Transactions (.csv)
              </button>
            </>
          ) : (
            <>
              <a
                href="/api/io/export/sqlite"
                download="combien.db"
                data-testid="export-sqlite-btn"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-4 w-4 text-emerald-600" />
                Download SQLite (.db)
              </a>
              <a
                href="/api/io/export/csv"
                download="combien_transactions.csv"
                data-testid="export-csv-btn"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-4 w-4 text-blue-600" />
                Export Transactions (.csv)
              </a>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
