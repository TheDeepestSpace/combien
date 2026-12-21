import { useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import type { Account, Category } from '../types/finance';
import { normalizeTime } from '../utils/format';

interface TransferModalProps {
  accounts: Account[];
  categories: Category[];
  defaultDate: string;
  onClose: () => void;
  onSubmit: (payload: {
    from_account_id: number;
    to_account_id: number;
    from_amount: number;
    to_amount: number;
    timestamp: string;
    category_id: number;
    note: string;
    exclude_from_report: boolean;
  }) => Promise<void>;
}

export function TransferModal({
  accounts,
  categories,
  defaultDate,
  onClose,
  onSubmit,
}: TransferModalProps) {
  const [fromId, setFromId] = useState<number>(accounts[0]?.id ?? 0);
  const [toId, setToId] = useState<number>(accounts[1]?.id ?? accounts[0]?.id ?? 0);
  const [fromAmount, setFromAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  const [dateStr, setDateStr] = useState(defaultDate);
  const [timeStr, setTimeStr] = useState('12:00:00');
  const [categoryId, setCategoryId] = useState<number>(
    categories.find((c) => c.name.toLowerCase().includes('transfer'))?.id ??
      categories.find((c) => c.name.toLowerCase() === 'saving')?.id ??
      categories[0]?.id ??
      0,
  );
  const [note, setNote] = useState('');
  const [excludeReport, setExcludeReport] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fromAcct = accounts.find((a) => a.id === fromId);
  const toAcct = accounts.find((a) => a.id === toId);
  const sameCurrency = fromAcct && toAcct && fromAcct.currency === toAcct.currency;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fAmt = Number.parseFloat(fromAmount);
    const tAmt = sameCurrency ? fAmt : Number.parseFloat(toAmount || fromAmount);
    if (!Number.isFinite(fAmt) || fAmt <= 0 || !Number.isFinite(tAmt) || tAmt <= 0) {
      setError('Enter positive transfer amounts');
      return;
    }
    if (fromId === toId) {
      setError('Source and destination accounts must differ');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        from_account_id: fromId,
        to_account_id: toId,
        from_amount: fAmt,
        to_amount: tAmt,
        timestamp: `${dateStr} ${normalizeTime(timeStr)}`,
        category_id: categoryId,
        note: note.trim(),
        exclude_from_report: excludeReport,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create transfer');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-semibold">Record Account Transfer</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">From Account</span>
              <select
                value={fromId}
                onChange={(e) => setFromId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">To Account</span>
              <select
                value={toId}
                onChange={(e) => setToId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">
                Amount ({fromAcct?.currency ?? 'CAD'})
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={fromAmount}
                onChange={(e) => setFromAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            {!sameCurrency && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-500">
                  Received ({toAcct?.currency ?? 'CAD'})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={toAmount}
                  onChange={(e) => setToAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Date</span>
              <input
                type="date"
                required
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Time (HH:MM:SS)</span>
              <input
                type="text"
                value={timeStr}
                onChange={(e) => setTimeStr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Category</span>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">Note (optional)</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Auto-fills transfer description if empty"
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-950"
            />
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={excludeReport}
              onChange={(e) => setExcludeReport(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Exclude both legs from spending/income reports
          </label>

          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Create Transfer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
