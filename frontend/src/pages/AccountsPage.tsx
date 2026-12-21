import { useState } from 'react';
import { AlertTriangle, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import type { AccountsSummary } from '../types/finance';
import { formatCurrency } from '../utils/format';

interface AccountsPageProps {
  summary: AccountsSummary;
  onChanged: () => Promise<void>;
}

export function AccountsPage({ summary, onChanged }: AccountsPageProps) {
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('CAD');
  const [profileId, setProfileId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editCurrency, setEditCurrency] = useState('CAD');
  const [editProfileId, setEditProfileId] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    try {
      await api.createAccount({
        name: name.trim(),
        currency: currency.trim().toUpperCase() || 'CAD',
        profile_id: profileId.trim() || null,
      });
      setName('');
      setCurrency('CAD');
      setProfileId('');
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account');
    }
  }

  async function handleSaveEdit(id: number) {
    setError(null);
    try {
      await api.updateAccount(id, {
        name: editName.trim(),
        currency: editCurrency.trim().toUpperCase(),
        profile_id: editProfileId.trim() || null,
      });
      setEditingId(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account');
    }
  }

  async function handleDelete(id: number) {
    setError(null);
    try {
      await api.deleteAccount(id);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account');
    }
  }

  return (
    <div className="space-y-5" data-testid="accounts-page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Accounts</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Running balances in native currency and CAD (base currency)
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-right dark:border-emerald-900 dark:bg-emerald-950/50">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            Total with Exclusions (CAD)
          </div>
          <div
            data-testid="accounts-total-cad"
            className="text-xl font-bold tabular-nums text-emerald-900 dark:text-emerald-100"
          >
            {formatCurrency(summary.total_cad)}
          </div>
        </div>
      </div>

      {/* Add Account Form */}
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
      >
        <label className="flex-1 min-w-[180px]">
          <span className="mb-1 block text-xs font-medium text-slate-500">Account Name</span>
          <input
            type="text"
            required
            data-testid="account-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Checking, TFSA, US Travel Card"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <label className="w-28">
          <span className="mb-1 block text-xs font-medium text-slate-500">Currency</span>
          <input
            type="text"
            required
            maxLength={10}
            data-testid="account-currency-input"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase())}
            placeholder="CAD"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm uppercase dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <label className="w-40">
          <span className="mb-1 block text-xs font-medium text-slate-500">Profile ID (legacy)</span>
          <input
            type="text"
            data-testid="account-profile-input"
            value={profileId}
            onChange={(e) => setProfileId(e.target.value)}
            placeholder="Optional"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <button
          type="submit"
          data-testid="account-add-btn"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Add Account
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="accounts-table">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Currency</th>
                <th className="px-4 py-2.5">Profile ID</th>
                <th className="px-4 py-2.5 text-right">Running Total</th>
                <th className="px-4 py-2.5 text-right">With Exclusions</th>
                <th className="px-4 py-2.5 text-right">With Exclusions (CAD)</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.accounts.map((a) => {
                const isEditing = editingId === a.id;
                return (
                  <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 tabular-nums text-slate-400">#{a.id}</td>
                    <td className="px-4 py-2.5 font-medium">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      ) : (
                        a.name
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editCurrency}
                          onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-sm uppercase dark:border-slate-700 dark:bg-slate-950"
                        />
                      ) : (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {a.currency}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editProfileId}
                          onChange={(e) => setEditProfileId(e.target.value)}
                          className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      ) : (
                        a.profile_id || '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatCurrency(a.running_total, a.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {formatCurrency(a.running_total_with_exclusions, a.currency)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                      <div className="inline-flex items-center gap-1.5">
                        {a.missing_fx_count > 0 && (
                          <span
                            title={`${a.missing_fx_count} transaction(s) missing strict FX rate`}
                            className="text-amber-600"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {formatCurrency(a.running_total_with_exclusions_cad, 'CAD')}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(a.id)}
                            className="rounded bg-emerald-600 p-1 text-white"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded bg-slate-200 p-1 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(a.id);
                              setEditName(a.name);
                              setEditCurrency(a.currency);
                              setEditProfileId(a.profile_id ?? '');
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(a.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
