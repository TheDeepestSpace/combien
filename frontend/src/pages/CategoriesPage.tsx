import { useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../api/client';
import type { Category } from '../types/finance';
import { formatCurrency } from '../utils/format';

interface CategoriesPageProps {
  categories: Category[];
  onChanged: () => Promise<void>;
}

export function CategoriesPage({ categories, onChanged }: CategoriesPageProps) {
  const [name, setName] = useState('');
  const [limit, setLimit] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editLimit, setEditLimit] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    try {
      const parsedLimit = limit.trim() ? Number.parseFloat(limit) : null;
      await api.createCategory({ name: name.trim(), monthly_limit: parsedLimit });
      setName('');
      setLimit('');
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create category');
    }
  }

  async function handleSaveEdit(id: number) {
    setError(null);
    try {
      const hasLimit = editLimit.trim() !== '';
      await api.updateCategory(id, {
        name: editName.trim(),
        monthly_limit: hasLimit ? Number.parseFloat(editLimit) : null,
        clear_monthly_limit: !hasLimit,
      });
      setEditingId(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update category');
    }
  }

  async function handleDelete(id: number) {
    setError(null);
    try {
      await api.deleteCategory(id);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete category');
    }
  }

  return (
    <div className="space-y-5" data-testid="categories-page">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Categories &amp; Monthly Limits</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {categories.length} categories · Any category with a Monthly Limit appears on the Dashboard
          tracker
        </p>
      </div>

      <form
        onSubmit={(e) => void handleCreate(e)}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
      >
        <label className="flex-1 min-w-[200px]">
          <span className="mb-1 block text-xs font-medium text-slate-500">Category Name</span>
          <input
            type="text"
            required
            data-testid="category-name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Groceries, Coffee, Utilities"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <label className="w-44">
          <span className="mb-1 block text-xs font-medium text-slate-500">
            Monthly Limit (CAD, optional)
          </span>
          <input
            type="number"
            min="0"
            step="0.01"
            data-testid="category-limit-input"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            placeholder="e.g. 800"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
          />
        </label>
        <button
          type="submit"
          data-testid="category-add-btn"
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="categories-table">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5 text-right">Monthly Limit</th>
                <th className="px-4 py-2.5">This Month Progress</th>
                <th className="px-4 py-2.5 text-right">Transactions</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {categories.map((c) => {
                const isEditing = editingId === c.id;
                const pct =
                  c.monthly_limit && c.monthly_limit > 0
                    ? Math.min(100, Math.round((c.current_month_spent_cad / c.monthly_limit) * 100))
                    : 0;
                const over =
                  c.monthly_limit !== null &&
                  c.monthly_limit > 0 &&
                  c.current_month_spent_cad > c.monthly_limit;

                return (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 tabular-nums text-slate-400">#{c.id}</td>
                    <td className="px-4 py-2.5 font-medium">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-950"
                        />
                      ) : (
                        c.name
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={editLimit}
                          onChange={(e) => setEditLimit(e.target.value)}
                          placeholder="None"
                          className="w-28 rounded border border-slate-300 bg-white px-2 py-1 text-right text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                      ) : c.monthly_limit !== null ? (
                        formatCurrency(c.monthly_limit)
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">—</span>
                      )}
                    </td>
                    <td className="w-56 px-4 py-2.5">
                      {c.monthly_limit !== null && c.monthly_limit > 0 ? (
                        <div>
                          <div className="mb-1 flex justify-between text-xs tabular-nums">
                            <span>{formatCurrency(c.current_month_spent_cad)}</span>
                            <span className={over ? 'font-semibold text-rose-600' : 'text-slate-400'}>
                              {Math.round((c.current_month_spent_cad / c.monthly_limit) * 100)}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className={`h-full rounded-full ${over ? 'bg-rose-500' : 'bg-emerald-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-xs tabular-nums text-slate-400">
                          {c.current_month_spent_cad > 0
                            ? `${formatCurrency(c.current_month_spent_cad)} spent`
                            : '—'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                      {c.transaction_count}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(c.id)}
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
                              setEditingId(c.id);
                              setEditName(c.name);
                              setEditLimit(c.monthly_limit !== null ? String(c.monthly_limit) : '');
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(c.id)}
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
