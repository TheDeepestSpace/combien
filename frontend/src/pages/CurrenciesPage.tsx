import { useEffect, useState } from 'react';
import { AlertTriangle, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { CurrenciesResponse } from '../types/finance';

interface CurrenciesPageProps {
  data: CurrenciesResponse;
  defaultDate: string;
  prefillRate: { date: string; currency: string } | null;
  onClearPrefill: () => void;
  onChanged: () => Promise<void>;
}

export function CurrenciesPage({
  data,
  defaultDate,
  prefillRate,
  onClearPrefill,
  onChanged,
}: CurrenciesPageProps) {
  const [dateStr, setDateStr] = useState(defaultDate);
  const [currency, setCurrency] = useState('USD');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (prefillRate) {
      setDateStr(prefillRate.date);
      setCurrency(prefillRate.currency);
      onClearPrefill();
    }
  }, [prefillRate, onClearPrefill]);

  async function handleUpsert(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const val = Number.parseFloat(price);
    if (!Number.isFinite(val) || val <= 0) {
      setError('Price for 1 CAD must be a positive number');
      return;
    }
    try {
      await api.upsertCurrency({
        date: dateStr,
        currency: currency.trim().toUpperCase(),
        price_for_1_cad: val,
      });
      setPrice('');
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save exchange rate');
    }
  }

  async function handleDelete(d: string, curr: string) {
    await api.deleteCurrency(d, curr);
    await onChanged();
  }

  return (
    <div className="space-y-5" data-testid="currencies-page">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Currencies (Manual FX Rates)</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Strict day-match conversion (<code className="text-xs">CAD = Amount / Price for 1 CAD</code>
          ). All rates are entered manually — zero external API calls.
        </p>
      </div>

      {/* Missing Rates Alert */}
      {data.missing_rates.length > 0 && (
        <div
          data-testid="missing-rates-alert"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40"
        >
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Missing Exchange Rates ({data.missing_rates.length})
          </div>
          <p className="mb-3 text-xs text-amber-800 dark:text-amber-300">
            Non-CAD transactions exist on these dates without an exact daily rate. Click any badge
            below to pre-fill the form.
          </p>
          <div className="flex flex-wrap gap-2">
            {data.missing_rates.map((m) => (
              <button
                key={`${m.date}-${m.currency}`}
                type="button"
                onClick={() => {
                  setDateStr(m.date);
                  setCurrency(m.currency);
                }}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 shadow-2xs hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
              >
                <span className="tabular-nums font-semibold">{m.date}</span> · {m.currency} (
                {m.transaction_count} tx)
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add/Update Rate Form */}
      <form
        onSubmit={(e) => void handleUpsert(e)}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
      >
        <label className="w-44">
          <span className="mb-1 block text-xs font-medium text-slate-500">Date</span>
          <input
            type="date"
            required
            data-testid="fx-date-input"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <label className="w-32">
          <span className="mb-1 block text-xs font-medium text-slate-500">Currency</span>
          <input
            type="text"
            required
            maxLength={10}
            data-testid="fx-currency-input"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            placeholder="USD"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm uppercase dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <label className="w-48">
          <span className="mb-1 block text-xs font-medium text-slate-500">Price for 1 CAD</span>
          <input
            type="number"
            required
            step="0.0001"
            min="0.0001"
            data-testid="fx-rate-input"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="e.g. 0.71"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <button
          type="submit"
          data-testid="fx-save-btn"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Save Rate
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-sm" data-testid="currencies-table">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2.5">DateCurrency Key</th>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Currency</th>
              <th className="px-4 py-2.5 text-right">Price for 1 CAD</th>
              <th className="px-4 py-2.5 text-right">1 Unit in CAD</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.rates.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No exchange rates added yet.
                </td>
              </tr>
            ) : (
              data.rates.map((r) => (
                <tr key={r.date_currency} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.date_currency}</td>
                  <td className="px-4 py-2.5 tabular-nums font-medium">{r.date}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold dark:bg-slate-800">
                      {r.currency}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                    {r.price_for_1_cad.toFixed(4)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                    ${(1 / r.price_for_1_cad).toFixed(4)} CAD
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      aria-label={`Delete rate ${r.date_currency}`}
                      onClick={() => void handleDelete(r.date, r.currency)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
