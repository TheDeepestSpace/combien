import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { QuickEntryRow } from '../components/QuickEntryRow';
import { TransferModal } from '../components/TransferModal';
import type { Account, Category, ExchangeRate, Transaction } from '../types/finance';
import { formatCurrency, formatSignedCad, normalizeTime, splitTimestamp } from '../utils/format';

interface TransactionsPageProps {
  accounts: Account[];
  categories: Category[];
  rates: ExchangeRate[];
  defaultDate: string;
  initialCategoryFilter: number | null;
  onClearInitialCategoryFilter: () => void;
  onDataChanged: () => Promise<void>;
  onJumpToAddRate: (date: string, currency: string) => void;
  /** Bumped when the ledger changes outside this page (e.g. an import commit). */
  ledgerVersion?: number;
}

export function TransactionsPage({
  accounts,
  categories,
  rates,
  defaultDate,
  initialCategoryFilter,
  onClearInitialCategoryFilter,
  onDataChanged,
  onJumpToAddRate,
  ledgerVersion = 0,
}: TransactionsPageProps) {
  const [items, setItems] = useState<Transaction[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  // Filters
  const [accountFilter, setAccountFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialCategoryFilter ? String(initialCategoryFilter) : '',
  );
  const [search, setSearch] = useState('');
  const [onlyMissingFx, setOnlyMissingFx] = useState(false);

  // Inline editing state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editAccountId, setEditAccountId] = useState<number>(0);
  const [editType, setEditType] = useState<'expense' | 'income'>('expense');
  const [editAbsAmount, setEditAbsAmount] = useState('');
  const [editCategoryId, setEditCategoryId] = useState<number>(0);
  const [editReceiver, setEditReceiver] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editExclReport, setEditExclReport] = useState(false);
  const [editExclTotal, setEditExclTotal] = useState(false);

  // Undo last deleted transaction
  const [lastDeleted, setLastDeleted] = useState<Transaction | null>(null);
  const [showTransferModal, setShowTransferModal] = useState(false);

  useEffect(() => {
    if (initialCategoryFilter !== null) {
      setCategoryFilter(String(initialCategoryFilter));
      onClearInitialCategoryFilter();
    }
  }, [initialCategoryFilter, onClearInitialCategoryFilter]);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getTransactions({
        account_id: accountFilter ? Number(accountFilter) : undefined,
        category_id: categoryFilter ? Number(categoryFilter) : undefined,
        search: search.trim() || undefined,
        only_missing_fx: onlyMissingFx,
        limit: 300,
      });
      setItems(res.items);
      setTotalCount(res.total_count);
    } finally {
      setLoading(false);
    }
  }, [accountFilter, categoryFilter, search, onlyMissingFx]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, ledgerVersion]);

  function startEdit(tx: Transaction) {
    const { date, time } = splitTimestamp(tx.timestamp);
    setEditingId(tx.id);
    setEditDate(date);
    setEditTime(time);
    setEditAccountId(tx.account_id);
    setEditType(tx.amount < 0 ? 'expense' : 'income');
    setEditAbsAmount(Math.abs(tx.amount).toFixed(2));
    setEditCategoryId(tx.category_id);
    setEditReceiver(tx.receiver);
    setEditNote(tx.note);
    setEditExclReport(tx.exclude_from_report);
    setEditExclTotal(tx.exclude_from_total);
  }

  async function saveEdit(txId: number) {
    const absVal = Number.parseFloat(editAbsAmount);
    if (!Number.isFinite(absVal) || absVal <= 0) return;
    const signed = editType === 'expense' ? -absVal : absVal;
    await api.updateTransaction(txId, {
      account_id: editAccountId,
      amount: signed,
      timestamp: `${editDate} ${normalizeTime(editTime)}`,
      category_id: editCategoryId,
      receiver: editReceiver,
      note: editNote,
      exclude_from_report: editExclReport,
      exclude_from_total: editExclTotal,
    });
    setEditingId(null);
    await Promise.all([loadTransactions(), onDataChanged()]);
  }

  async function handleDelete(tx: Transaction) {
    await api.deleteTransaction(tx.id);
    setLastDeleted(tx);
    await Promise.all([loadTransactions(), onDataChanged()]);
  }

  async function handleUndoDelete() {
    if (!lastDeleted) return;
    await api.createTransaction({
      account_id: lastDeleted.account_id,
      amount: lastDeleted.amount,
      timestamp: lastDeleted.timestamp,
      category_id: lastDeleted.category_id,
      receiver: lastDeleted.receiver,
      note: lastDeleted.note,
      exclude_from_report: lastDeleted.exclude_from_report,
      exclude_from_total: lastDeleted.exclude_from_total,
    });
    setLastDeleted(null);
    await Promise.all([loadTransactions(), onDataChanged()]);
  }

  return (
    <div className="space-y-5" data-testid="transactions-page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Transactions</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {totalCount.toLocaleString('en-CA')} matching transactions
          </p>
        </div>
        <div className="flex items-center gap-2">
          {lastDeleted && (
            <button
              type="button"
              data-testid="undo-delete-btn"
              onClick={() => void handleUndoDelete()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Undo delete ({lastDeleted.receiver || lastDeleted.category_name})
            </button>
          )}
          <button
            type="button"
            data-testid="open-transfer-btn"
            disabled={accounts.length < 2}
            onClick={() => setShowTransferModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeftRight className="h-4 w-4 text-emerald-600" />
            Transfer
          </button>
        </div>
      </div>

      {/* Fast Keyboard-First Entry */}
      {accounts.length > 0 && categories.length > 0 ? (
        <QuickEntryRow
          accounts={accounts}
          categories={categories}
          rates={rates}
          defaultDate={defaultDate}
          onJumpToAddRate={onJumpToAddRate}
          onSubmit={async (payload) => {
            await api.createTransaction(payload);
            await Promise.all([loadTransactions(), onDataChanged()]);
          }}
        />
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Add at least one Account and one Category (or import your `.xlsm`) to begin entering
          transactions.
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            aria-label="Search transactions"
            data-testid="tx-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receiver, note, category, account..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-sm focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
        <select
          aria-label="Filter by account"
          data-testid="tx-filter-account"
          value={accountFilter}
          onChange={(e) => setAccountFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All accounts</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          data-testid="tx-filter-category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={onlyMissingFx}
            onChange={(e) => setOnlyMissingFx(e.target.checked)}
            className="rounded border-slate-300 text-amber-600"
          />
          Missing FX only
        </label>
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="transactions-table">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Account</th>
                <th className="px-3 py-2.5 text-right">Amount</th>
                <th className="px-3 py-2.5 text-right">Amount CAD</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Receiver</th>
                <th className="px-3 py-2.5">Note</th>
                <th className="px-3 py-2.5 text-center">Flags</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    Loading transactions...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                    No transactions match the current filter.
                  </td>
                </tr>
              ) : (
                items.map((tx) => {
                  const isEditing = editingId === tx.id;
                  if (isEditing) {
                    return (
                      <tr key={tx.id} className="bg-emerald-50/40 dark:bg-emerald-950/20">
                        <td className="px-2 py-2">
                          <div className="flex gap-1">
                            <input
                              type="date"
                              value={editDate}
                              onChange={(e) => setEditDate(e.target.value)}
                              className="w-32 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                            />
                            <input
                              type="text"
                              value={editTime}
                              onChange={(e) => setEditTime(e.target.value)}
                              className="w-20 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <select
                            value={editAccountId}
                            onChange={(e) => setEditAccountId(Number(e.target.value))}
                            className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                          >
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2" colSpan={2}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditType((t) => (t === 'expense' ? 'income' : 'expense'))}
                              className={`rounded px-1.5 py-1 text-xs font-semibold ${
                                editType === 'expense'
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              {editType === 'expense' ? 'Exp' : 'Inc'}
                            </button>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={editAbsAmount}
                              onChange={(e) => setEditAbsAmount(e.target.value)}
                              className="w-24 rounded border border-slate-300 bg-white px-1.5 py-1 text-right text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <select
                            value={editCategoryId}
                            onChange={(e) => setEditCategoryId(Number(e.target.value))}
                            className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                          >
                            {categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={editReceiver}
                            onChange={(e) => setEditReceiver(e.target.value)}
                            className="w-28 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            className="w-36 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </td>
                        <td className="px-2 py-2 text-center text-xs">
                          <div className="flex flex-col items-start gap-0.5">
                            <label className="inline-flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={editExclReport}
                                onChange={(e) => setEditExclReport(e.target.checked)}
                              />
                              Rep
                            </label>
                            <label className="inline-flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={editExclTotal}
                                onChange={(e) => setEditExclTotal(e.target.checked)}
                              />
                              Tot
                            </label>
                          </div>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              aria-label="Save edit"
                              onClick={() => void saveEdit(tx.id)}
                              className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Cancel edit"
                              onClick={() => setEditingId(null)}
                              className="rounded bg-slate-200 p-1 text-slate-700 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-200"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={tx.id}
                      data-testid={`tx-row-${tx.id}`}
                      className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="whitespace-nowrap px-3 py-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {tx.timestamp}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium">
                        {tx.account_name}
                        {tx.account_currency !== 'CAD' && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {tx.account_currency}
                          </span>
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums ${
                          tx.amount < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {formatCurrency(tx.amount, tx.account_currency)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {tx.missing_fx ? (
                          <button
                            type="button"
                            onClick={() => onJumpToAddRate(tx.timestamp.slice(0, 10), tx.account_currency)}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-950/70 dark:text-amber-300"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Missing FX
                          </button>
                        ) : (
                          <span
                            className={`font-semibold ${
                              (tx.amount_cad ?? 0) < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {formatSignedCad(tx.amount_cad)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {tx.category_name}
                        </span>
                      </td>
                      <td className="max-w-[150px] truncate px-3 py-2 text-slate-700 dark:text-slate-200">
                        {tx.receiver || <span className="text-slate-300 dark:text-slate-600">—</span>}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-2 text-slate-500 dark:text-slate-400">
                        {tx.note || <span className="text-slate-300 dark:text-slate-600">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-center">
                        <div className="flex justify-center gap-1">
                          {tx.exclude_from_report && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                              No-Rep
                            </span>
                          )}
                          {tx.exclude_from_total && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              No-Tot
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            aria-label={`Edit transaction ${tx.id}`}
                            onClick={() => startEdit(tx)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete transaction ${tx.id}`}
                            onClick={() => void handleDelete(tx)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showTransferModal && (
        <TransferModal
          accounts={accounts}
          categories={categories}
          defaultDate={defaultDate}
          onClose={() => setShowTransferModal(false)}
          onSubmit={async (payload) => {
            await api.createTransfer(payload);
            await Promise.all([loadTransactions(), onDataChanged()]);
          }}
        />
      )}
    </div>
  );
}
