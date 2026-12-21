import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Plus } from 'lucide-react';
import type { Account, Category, ExchangeRate } from '../types/finance';
import { evaluatePositiveAmount, formatCurrency, normalizeTime } from '../utils/format';
import { TypeaheadSelect } from './TypeaheadSelect';

interface QuickEntryRowProps {
  accounts: Account[];
  categories: Category[];
  rates: ExchangeRate[];
  defaultDate: string;
  onSubmit: (payload: {
    account_id: number;
    amount: number;
    timestamp: string;
    category_id: number;
    receiver: string;
    note: string;
    exclude_from_report: boolean;
    exclude_from_total: boolean;
  }) => Promise<void>;
  onJumpToAddRate?: (date: string, currency: string) => void;
}

export function QuickEntryRow({
  accounts,
  categories,
  rates,
  defaultDate,
  onSubmit,
  onJumpToAddRate,
}: QuickEntryRowProps) {
  // Sticky fields preserved across Enter submissions: Date & Account
  const [dateStr, setDateStr] = useState(defaultDate);
  const [timeStr, setTimeStr] = useState('12:00:00');
  const [accountId, setAccountId] = useState<number | null>(accounts[0]?.id ?? null);

  // Per-entry fields reset after Enter
  const [txType, setTxType] = useState<'expense' | 'income'>('expense');
  const [amountInput, setAmountInput] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(categories[0]?.id ?? null);
  const [receiver, setReceiver] = useState('');
  const [note, setNote] = useState('');
  const [excludeReport, setExcludeReport] = useState(false);
  const [excludeTotal, setExcludeTotal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountRef = useRef<HTMLInputElement | null>(null);
  const categoryRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (accountId === null && accounts.length > 0) {
      setAccountId(accounts[0].id);
    }
  }, [accounts, accountId]);

  useEffect(() => {
    if (categoryId === null && categories.length > 0) {
      setCategoryId(categories[0].id);
    }
  }, [categories, categoryId]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? null,
    [accounts, accountId],
  );

  const parsedAbsAmount = useMemo(() => evaluatePositiveAmount(amountInput), [amountInput]);
  const signedAmount = useMemo(() => {
    if (parsedAbsAmount === null) return null;
    return txType === 'expense' ? -parsedAbsAmount : parsedAbsAmount;
  }, [parsedAbsAmount, txType]);

  // Strict day-match FX preview
  const fxPreview = useMemo(() => {
    if (!selectedAccount) return { cad: null as number | null, missingFx: false };
    const curr = selectedAccount.currency.toUpperCase();
    if (curr === 'CAD') {
      return { cad: signedAmount, missingFx: false };
    }
    const rate = rates.find((r) => r.date === dateStr && r.currency.toUpperCase() === curr);
    if (!rate) {
      return { cad: null, missingFx: true };
    }
    return {
      cad: signedAmount !== null ? Math.round((signedAmount / rate.price_for_1_cad) * 100) / 100 : null,
      missingFx: false,
    };
  }, [selectedAccount, rates, dateStr, signedAmount]);

  const accountOptions = useMemo(
    () => accounts.map((a) => ({ id: a.id, label: a.name, meta: a.currency })),
    [accounts],
  );
  const categoryOptions = useMemo(
    () => categories.map((c) => ({ id: c.id, label: c.name })),
    [categories],
  );

  async function handleSave() {
    setError(null);
    if (accountId === null) {
      setError('Select an account');
      return;
    }
    if (categoryId === null) {
      setError('Select a category');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      setError('Valid YYYY-MM-DD date required');
      return;
    }
    if (signedAmount === null) {
      setError('Enter a positive amount');
      amountRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        account_id: accountId,
        amount: signedAmount,
        timestamp: `${dateStr} ${normalizeTime(timeStr)}`,
        category_id: categoryId,
        receiver: receiver.trim(),
        note: note.trim(),
        exclude_from_report: excludeReport,
        exclude_from_total: excludeTotal,
      });
      // Keep Date & Account sticky! Reset per-entry fields & jump straight back to Amount
      setAmountInput('');
      setReceiver('');
      setNote('');
      setExcludeReport(false);
      setExcludeTotal(false);
      setTxType('expense');
      setTimeout(() => {
        amountRef.current?.focus();
      }, 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  function handleAmountChange(raw: string) {
    // Allow rapid sign prefixing: typing '-' flips to Expense, '+' flips to Income
    if (raw.startsWith('-')) {
      setTxType('expense');
      setAmountInput(raw.slice(1));
      return;
    }
    if (raw.startsWith('+')) {
      setTxType('income');
      setAmountInput(raw.slice(1));
      return;
    }
    setAmountInput(raw);
  }

  function handleToggleKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'e' || e.key === 'E' || e.key === '-') {
      e.preventDefault();
      setTxType('expense');
    } else if (e.key === 'i' || e.key === 'I' || e.key === '+') {
      e.preventDefault();
      setTxType('income');
    } else if (e.key === ' ') {
      e.preventDefault();
      setTxType((prev) => (prev === 'expense' ? 'income' : 'expense'));
    }
  }

  function handleInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
    }
  }

  return (
    <div
      data-testid="quick-entry-bar"
      className="rounded-xl border border-emerald-200/80 bg-white p-3.5 shadow-sm dark:border-emerald-900/60 dark:bg-slate-900"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-emerald-600 text-white">
            <Plus className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            Quick Entry
          </span>
          <span className="hidden text-xs text-slate-400 sm:inline">
            Tab between fields · Type to search Category/Account · Enter to save (Date &amp; Account stay sticky)
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {fxPreview.missingFx && selectedAccount && (
            <button
              type="button"
              onClick={() => onJumpToAddRate?.(dateStr, selectedAccount.currency)}
              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800 hover:bg-amber-200 dark:bg-amber-950/70 dark:text-amber-300"
            >
              <AlertTriangle className="h-3 w-3" />
              No {selectedAccount.currency} rate for {dateStr}
            </button>
          )}
          {!fxPreview.missingFx && fxPreview.cad !== null && (
            <span
              data-testid="quick-entry-cad-preview"
              className={`tabular-nums font-semibold ${
                fxPreview.cad < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              CAD: {formatCurrency(fxPreview.cad, 'CAD')}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
        {/* Date & HH:MM:SS */}
        <div className="flex gap-1.5 md:col-span-3">
          <input
            type="date"
            aria-label="Date"
            data-testid="qe-date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            onKeyDown={handleInputKeyDown}
            className="w-[62%] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <input
            type="text"
            aria-label="Time (HH:MM:SS)"
            data-testid="qe-time"
            value={timeStr}
            onChange={(e) => setTimeStr(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="HH:MM:SS"
            title="Time (HH:MM:SS)"
            className="w-[38%] rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums text-slate-700 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          />
        </div>

        {/* Account */}
        <div className="md:col-span-2">
          <TypeaheadSelect
            options={accountOptions}
            value={accountId}
            onChange={setAccountId}
            placeholder="Account"
            ariaLabel="Account"
            testId="qe-account"
            onEnterWithSelection={() => void handleSave()}
          />
        </div>

        {/* Expense/Income toggle + Absolute Amount */}
        <div className="flex gap-1 md:col-span-2">
          <button
            type="button"
            aria-label="Transaction type"
            data-testid="qe-type-toggle"
            onClick={() => setTxType((t) => (t === 'expense' ? 'income' : 'expense'))}
            onKeyDown={handleToggleKeyDown}
            title="Press Space, E/- for Expense, I/+ for Income"
            className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
              txType === 'expense'
                ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
            }`}
          >
            {txType === 'expense' ? (
              <>
                <ArrowDownRight className="h-3.5 w-3.5" />
                Exp
              </>
            ) : (
              <>
                <ArrowUpRight className="h-3.5 w-3.5" />
                Inc
              </>
            )}
          </button>
          <input
            ref={amountRef}
            type="text"
            inputMode="decimal"
            aria-label="Amount"
            data-testid="qe-amount"
            value={amountInput}
            onChange={(e) => handleAmountChange(e.target.value)}
            onBlur={() => {
              const val = evaluatePositiveAmount(amountInput);
              if (val !== null && /[+\-*/()]/.test(amountInput)) {
                setAmountInput(val.toFixed(2));
              }
            }}
            onKeyDown={handleInputKeyDown}
            placeholder="0.00"
            className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-medium tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {/* Category */}
        <div className="md:col-span-2">
          <TypeaheadSelect
            options={categoryOptions}
            value={categoryId}
            onChange={setCategoryId}
            placeholder="Category"
            ariaLabel="Category"
            inputRef={categoryRef}
            testId="qe-category"
            onEnterWithSelection={() => void handleSave()}
          />
        </div>

        {/* Receiver */}
        <div className="md:col-span-1">
          <input
            type="text"
            aria-label="Receiver"
            data-testid="qe-receiver"
            value={receiver}
            onChange={(e) => setReceiver(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Receiver"
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        {/* Note + Submit */}
        <div className="flex gap-1.5 md:col-span-2">
          <input
            type="text"
            aria-label="Note"
            data-testid="qe-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Note"
            className="w-full min-w-0 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="button"
            data-testid="qe-submit"
            disabled={submitting}
            onClick={() => void handleSave()}
            className="shrink-0 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      </div>

      {/* Flags + Error */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="qe-excl-report"
              checked={excludeReport}
              onChange={(e) => setExcludeReport(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Exclude from report
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              data-testid="qe-excl-total"
              checked={excludeTotal}
              onChange={(e) => setExcludeTotal(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            Exclude from total
          </label>
        </div>
        {error && (
          <span data-testid="qe-error" className="font-medium text-rose-600 dark:text-rose-400">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
