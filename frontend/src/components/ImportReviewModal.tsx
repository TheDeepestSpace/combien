import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, FileText, Trash2, Wand2, X } from 'lucide-react';
import { api } from '../api/client';
import type { Category, ImportBatch, ImportRow, ImportRowPatch } from '../types/finance';
import { formatCurrency, splitTimestamp } from '../utils/format';

type RowFilter = 'all' | 'uncategorized' | 'duplicates';

interface ImportReviewModalProps {
  batchId: number;
  categories: Category[];
  onClose: () => void;
  onChanged: () => Promise<void>;
}

const inputCls =
  'w-full rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950';

function similarKey(row: ImportRow): string {
  return row.src_description.trim().toLowerCase();
}

export function ImportReviewModal({
  batchId,
  categories,
  onClose,
  onChanged,
}: ImportReviewModalProps) {
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [filter, setFilter] = useState<RowFilter>('all');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getImport(batchId)
      .then((b) => {
        if (!cancelled) setBatch(b);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load import');
      });
    return () => {
      cancelled = true;
    };
  }, [batchId]);

  const catName = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  async function run(fn: () => Promise<ImportBatch | void>) {
    setError(null);
    try {
      const next = await fn();
      if (next) setBatch(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  }

  function patchRow(row: ImportRow, patch: ImportRowPatch) {
    return run(() => api.updateImportRow(batchId, row.id, patch));
  }

  async function discardRow(row: ImportRow) {
    if (!batch) return;
    await run(async () => {
      await api.discardImportRow(batchId, row.id);
      if (batch.rows.length === 1) {
        await onChanged();
        onClose();
        return;
      }
      return api.getImport(batchId);
    });
  }

  async function discardBatch() {
    if (!window.confirm('Discard this whole import? Nothing will be added to the ledger.')) return;
    setBusy(true);
    await run(async () => {
      await api.discardImport(batchId);
      await onChanged();
      onClose();
    });
    setBusy(false);
  }

  async function commit() {
    setBusy(true);
    await run(async () => {
      await api.commitImport(batchId);
      await onChanged();
      onClose();
    });
    setBusy(false);
  }

  function similarRows(row: ImportRow): ImportRow[] {
    if (!batch) return [];
    const key = similarKey(row);
    return batch.rows.filter(
      (r) =>
        r.id !== row.id &&
        similarKey(r) === key &&
        (r.category_id !== row.category_id || r.receiver !== row.receiver),
    );
  }

  function applyToSimilar(row: ImportRow) {
    const ids = similarRows(row).map((r) => r.id);
    if (ids.length === 0) return;
    return run(() =>
      api.updateImportRows(batchId, ids, {
        ...(row.category_id !== null ? { category_id: row.category_id } : {}),
        receiver: row.receiver,
      }),
    );
  }

  const rows = batch?.rows ?? [];
  const included = rows.filter((r) => r.include);
  const uncategorized = included.filter((r) => r.category_id === null);
  const duplicates = rows.filter((r) => r.duplicate_of !== null);
  const visible = rows.filter((r) =>
    filter === 'uncategorized'
      ? r.category_id === null
      : filter === 'duplicates'
        ? r.duplicate_of !== null
        : true,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div
        data-testid="import-review-modal"
        className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileText className="h-5 w-5 text-blue-600" />
            <div>
              <h2 className="text-base font-semibold">Review Import</h2>
              {batch && (
                <p className="text-xs text-slate-500">
                  {batch.filename || 'CSV'} → <span className="font-medium">{batch.account_name}</span>
                  {' · '}
                  {rows.length} uncommitted row(s). Nothing is in your ledger until you commit.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close (keeps the import pending)"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 py-2.5 text-xs">
          {(
            [
              ['all', `All (${rows.length})`],
              ['uncategorized', `Uncategorized (${rows.filter((r) => r.category_id === null).length})`],
              ['duplicates', `Duplicates (${duplicates.length})`],
            ] as Array<[RowFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              data-testid={`import-filter-${key}`}
              onClick={() => setFilter(key)}
              className={`rounded-full border px-2.5 py-1 font-medium ${
                filter === key
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-5 mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-auto px-5">
          {!batch && !error && <p className="py-6 text-sm text-slate-500">Loading…</p>}
          {batch && (
            <table className="w-full table-fixed text-xs" data-testid="import-rows-table">
              <colgroup>
                <col className="w-8" />
                <col className="w-32" />
                <col className="w-48" />
                <col className="w-24" />
                <col className="w-40" />
                <col className="w-40" />
                <col />
                <col className="w-8" />
              </colgroup>
              <thead className="sticky top-0 bg-white text-left text-[11px] uppercase tracking-wide text-slate-500 dark:bg-slate-900">
                <tr>
                  <th className="py-2" title="Include in commit">
                    ✓
                  </th>
                  <th>Date</th>
                  <th>Description</th>
                  <th className="text-right pr-2">Amount</th>
                  <th>Category</th>
                  <th>Receiver</th>
                  <th>Note</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const ts = splitTimestamp(row.timestamp);
                  const similar = similarRows(row);
                  const sugCat =
                    row.suggested_category_id !== null &&
                    row.suggested_category_id !== row.category_id
                      ? row.suggested_category_id
                      : null;
                  const sugRecv =
                    row.suggested_receiver && row.suggested_receiver !== row.receiver
                      ? row.suggested_receiver
                      : null;
                  return (
                    <tr
                      key={row.id}
                      data-testid="import-row"
                      className={`border-t border-slate-100 align-top dark:border-slate-800 ${
                        row.include ? '' : 'opacity-50'
                      } ${row.duplicate_of !== null ? 'bg-amber-50/60 dark:bg-amber-950/20' : ''}`}
                    >
                      <td className="py-1.5">
                        <input
                          type="checkbox"
                          aria-label="Include row"
                          checked={row.include}
                          onChange={(e) => void patchRow(row, { include: e.target.checked })}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          key={`d-${row.timestamp}`}
                          type="date"
                          aria-label="Date"
                          defaultValue={ts.date}
                          onBlur={(e) => {
                            const v = e.target.value;
                            if (v && v !== ts.date) void patchRow(row, { timestamp: `${v} ${ts.time}` });
                          }}
                          className={inputCls}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <div className="truncate font-medium" title={row.src_description}>
                          {row.src_description}
                        </div>
                        {row.src_balance !== null && (
                          <div className="text-[10px] text-slate-400">
                            Bal {formatCurrency(row.src_balance)}
                          </div>
                        )}
                        {row.duplicate_of !== null && (
                          <div
                            data-testid="duplicate-flag"
                            className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Already imported (#{row.duplicate_of})
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          key={`a-${row.amount}`}
                          type="number"
                          step="0.01"
                          aria-label="Amount"
                          defaultValue={row.amount.toFixed(2)}
                          onBlur={(e) => {
                            const v = Number.parseFloat(e.target.value);
                            if (Number.isFinite(v) && Math.abs(v - row.amount) > 0.0001)
                              void patchRow(row, { amount: v });
                          }}
                          className={`${inputCls} text-right tabular-nums ${
                            row.amount < 0 ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                        />
                      </td>
                      <td className="py-1.5 pr-2">
                        <select
                          aria-label="Category"
                          value={row.category_id ?? ''}
                          onChange={(e) =>
                            void patchRow(row, {
                              category_id: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className={`${inputCls} ${
                            row.category_id === null && row.include
                              ? 'border-amber-400 dark:border-amber-600'
                              : ''
                          }`}
                        >
                          <option value="">— Uncategorized —</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {sugCat !== null && catName.has(sugCat) && (
                          <button
                            type="button"
                            data-testid="suggest-category"
                            onClick={() => void patchRow(row, { category_id: sugCat })}
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline"
                          >
                            <Wand2 className="h-3 w-3" />
                            {catName.get(sugCat)}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          key={`r-${row.receiver}`}
                          type="text"
                          aria-label="Receiver"
                          defaultValue={row.receiver}
                          onBlur={(e) => {
                            if (e.target.value !== row.receiver)
                              void patchRow(row, { receiver: e.target.value });
                          }}
                          className={inputCls}
                        />
                        {sugRecv && (
                          <button
                            type="button"
                            onClick={() => void patchRow(row, { receiver: sugRecv })}
                            className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-[10px] text-blue-600 hover:underline"
                          >
                            <Wand2 className="h-3 w-3 shrink-0" />
                            {sugRecv}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pr-2">
                        <input
                          key={`n-${row.note}`}
                          type="text"
                          aria-label="Note"
                          defaultValue={row.note}
                          onBlur={(e) => {
                            if (e.target.value !== row.note)
                              void patchRow(row, { note: e.target.value });
                          }}
                          className={inputCls}
                        />
                        {similar.length > 0 && row.category_id !== null && (
                          <button
                            type="button"
                            data-testid="apply-similar"
                            onClick={() => void applyToSimilar(row)}
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-blue-600 hover:underline"
                          >
                            <Copy className="h-3 w-3" />
                            Apply category &amp; receiver to {similar.length} similar
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          title="Discard row"
                          aria-label="Discard row"
                          onClick={() => void discardRow(row)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {visible.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-400">
                      No rows match this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <div className="text-xs text-slate-500" data-testid="import-summary">
            {included.length} to commit
            {rows.length - included.length > 0 && ` · ${rows.length - included.length} skipped`}
            {uncategorized.length > 0 && (
              <span className="ml-1 font-medium text-amber-600">
                · {uncategorized.length} still need a category
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="import-discard-batch"
              disabled={busy || !batch}
              onClick={() => void discardBatch()}
              className="rounded-lg border border-rose-200 px-3.5 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
            >
              Discard import
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Close
            </button>
            <button
              type="button"
              data-testid="import-commit"
              disabled={busy || !batch || included.length === 0 || uncategorized.length > 0}
              onClick={() => void commit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              Commit {included.length} transaction(s)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
