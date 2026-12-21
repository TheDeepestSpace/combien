import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { AlertTriangle, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import type { AccumulatedSeries, AppSettings, DashboardData } from '../types/finance';
import { EChart } from '../components/EChart';
import { formatCurrency, formatSignedCad } from '../utils/format';

interface DashboardPageProps {
  data: DashboardData | null;
  settings: AppSettings;
  darkMode: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onDrillToCategory: (categoryId: number) => void;
  onJumpToCurrencies: () => void;
}

const CHART_PALETTE = [
  '#10b981',
  '#3b82f6',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#f97316',
  '#14b8a6',
  '#6366f1',
  '#eab308',
];

function buildAccumulatedOption(series: AccumulatedSeries, darkMode: boolean): EChartsOption {
  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';
  const dates = series.points.map((p) => p.date);
  return {
    tooltip: {
      trigger: 'axis',
      backgroundColor: darkMode ? '#0f172a' : '#ffffff',
      borderColor: darkMode ? '#334155' : '#e2e8f0',
      textStyle: { color: darkMode ? '#f1f5f9' : '#0f172a', fontSize: 12 },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : [];
        if (list.length === 0) return '';
        const idx = (list[0] as { dataIndex?: number }).dataIndex ?? 0;
        const pt = series.points[idx];
        if (!pt) return '';
        return [
          `<div style="font-weight:600;margin-bottom:4px">${pt.timestamp}</div>`,
          `<div style="color:#10b981">Income: ${formatCurrency(pt.income_running)}</div>`,
          `<div style="color:#f43f5e">Spending: ${formatCurrency(pt.spending_running)}</div>`,
          `<div style="color:#3b82f6;font-weight:600">Profit: ${formatSignedCad(pt.profit)}</div>`,
        ].join('');
      },
    },
    legend: {
      bottom: 0,
      textStyle: { color: textColor, fontSize: 12 },
    },
    grid: { top: 18, left: 58, right: 16, bottom: 42 },
    xAxis: {
      type: 'category',
      data: dates,
      axisLabel: { color: textColor, fontSize: 11 },
      axisLine: { lineStyle: { color: gridColor } },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        color: textColor,
        fontSize: 11,
        formatter: (v: number) => `$${v.toLocaleString('en-CA')}`,
      },
      splitLine: { lineStyle: { color: gridColor } },
    },
    series: [
      {
        name: 'Income',
        type: 'line',
        data: series.points.map((p) => p.income),
        connectNulls: true,
        smooth: false,
        symbolSize: 5,
        itemStyle: { color: '#10b981' },
        lineStyle: { width: 2.2 },
      },
      {
        name: 'Spending',
        type: 'line',
        data: series.points.map((p) => p.spending),
        connectNulls: true,
        smooth: false,
        symbolSize: 5,
        itemStyle: { color: '#f43f5e' },
        lineStyle: { width: 2.2 },
      },
      {
        name: 'Profit',
        type: 'line',
        data: series.points.map((p) => p.profit),
        connectNulls: true,
        smooth: false,
        symbolSize: 4,
        itemStyle: { color: '#3b82f6' },
        lineStyle: { width: 2, type: 'dashed' },
      },
    ],
  };
}

export function DashboardPage({
  data,
  settings,
  darkMode,
  onUpdateSettings,
  onDrillToCategory,
  onJumpToCurrencies,
}: DashboardPageProps) {
  const [selectedBudgetIdx, setSelectedBudgetIdx] = useState(0);

  const textColor = darkMode ? '#cbd5e1' : '#475569';
  const gridColor = darkMode ? '#1e293b' : '#e2e8f0';

  const activeBudget = data?.budget_trackers[selectedBudgetIdx] ?? data?.budget_trackers[0] ?? null;

  const budgetOption: EChartsOption = useMemo(() => {
    if (!activeBudget) return {};
    return {
      tooltip: {
        trigger: 'axis',
        backgroundColor: darkMode ? '#0f172a' : '#ffffff',
        borderColor: darkMode ? '#334155' : '#e2e8f0',
        textStyle: { color: darkMode ? '#f1f5f9' : '#0f172a', fontSize: 12 },
      },
      legend: { top: 0, textStyle: { color: textColor, fontSize: 12 } },
      grid: { top: 32, left: 54, right: 16, bottom: 28 },
      xAxis: {
        type: 'category',
        data: activeBudget.points.map((p) => p.date),
        axisLabel: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: gridColor } },
      },
      yAxis: {
        type: 'value',
        max: (val) => Math.ceil(Math.max(val.max, activeBudget.monthly_limit * 1.1) / 100) * 100,
        axisLabel: {
          color: textColor,
          fontSize: 11,
          formatter: (v: number) => `$${Math.round(v).toLocaleString('en-CA')}`,
        },
        splitLine: { lineStyle: { color: gridColor } },
      },
      series: [
        {
          name: `${activeBudget.category_name} spent`,
          type: 'line',
          data: activeBudget.points.map((p) => p.cumulative_spent),
          itemStyle: { color: '#f59e0b' },
          areaStyle: { color: 'rgba(245, 158, 11, 0.12)' },
          lineStyle: { width: 2.5 },
        },
        {
          name: 'Monthly limit',
          type: 'line',
          data: activeBudget.points.map((p) => p.limit),
          symbol: 'none',
          itemStyle: { color: '#ef4444' },
          lineStyle: { width: 2, type: 'dashed' },
        },
      ],
    };
  }, [activeBudget, darkMode, textColor, gridColor]);

  const thisMonthOption = useMemo(
    () => (data ? buildAccumulatedOption(data.this_month, darkMode) : {}),
    [data, darkMode],
  );
  const lastMonthOption = useMemo(
    () => (data ? buildAccumulatedOption(data.last_month, darkMode) : {}),
    [data, darkMode],
  );
  const customRangeOption = useMemo(
    () => (data ? buildAccumulatedOption(data.custom_range, darkMode) : {}),
    [data, darkMode],
  );

  const pieOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    return {
      color: CHART_PALETTE,
      tooltip: {
        trigger: 'item',
        backgroundColor: darkMode ? '#0f172a' : '#ffffff',
        borderColor: darkMode ? '#334155' : '#e2e8f0',
        textStyle: { color: darkMode ? '#f1f5f9' : '#0f172a', fontSize: 12 },
        formatter: (params: unknown) => {
          const p = params as { name?: string; value?: number; percent?: number };
          return `<strong>${p.name ?? ''}</strong><br/>${formatCurrency(p.value ?? 0)} (${p.percent ?? 0}%)`;
        },
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { color: textColor, fontSize: 11 },
      },
      series: [
        {
          name: 'Per-category spending',
          type: 'pie',
          radius: ['42%', '70%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 4, borderColor: darkMode ? '#0f172a' : '#ffffff', borderWidth: 2 },
          label: { show: false },
          data: data.category_breakdown.items.map((item) => ({
            name: item.category_name,
            value: item.amount_cad,
          })),
        },
      ],
    };
  }, [data, darkMode, textColor]);

  const monthlyStackedOption: EChartsOption = useMemo(() => {
    if (!data) return {};
    return {
      color: CHART_PALETTE,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: darkMode ? '#0f172a' : '#ffffff',
        borderColor: darkMode ? '#334155' : '#e2e8f0',
        textStyle: { color: darkMode ? '#f1f5f9' : '#0f172a', fontSize: 12 },
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { color: textColor, fontSize: 11 },
      },
      grid: { top: 20, left: 58, right: 16, bottom: 48 },
      xAxis: {
        type: 'category',
        data: data.monthly_by_category.months,
        axisLabel: { color: textColor, fontSize: 11 },
        axisLine: { lineStyle: { color: gridColor } },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: textColor,
          fontSize: 11,
          formatter: (v: number) => `$${v.toLocaleString('en-CA')}`,
        },
        splitLine: { lineStyle: { color: gridColor } },
      },
      series: data.monthly_by_category.series.map((s) => ({
        name: s.category_name,
        type: 'bar',
        stack: 'spending',
        emphasis: { focus: 'series' },
        data: s.values,
      })),
    };
  }, [data, darkMode, textColor, gridColor]);

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-400">
        Loading dashboard...
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="dashboard-page">
      {/* Header + KPI strip */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Dashboard</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Financial overview as of <span className="tabular-nums font-medium">{data.as_of_date}</span>
          </p>
        </div>
        {data.accounts_missing_fx_count > 0 && (
          <button
            type="button"
            onClick={onJumpToCurrencies}
            className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4" />
            {data.accounts_missing_fx_count} transaction(s) missing strict daily FX rate — Add rates
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Net Worth (CAD)</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <div
            data-testid="kpi-net-worth"
            className="mt-2 text-2xl font-bold tabular-nums tracking-tight"
          >
            {formatCurrency(data.net_worth_cad)}
          </div>
          <div className="mt-1 text-xs text-slate-400">Excludes flagged totals</div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>This Month Income</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div
            data-testid="kpi-month-income"
            className="mt-2 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400"
          >
            {formatCurrency(data.this_month.total_income)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Last month: {formatCurrency(data.last_month.total_income)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>This Month Spending</span>
            <TrendingDown className="h-4 w-4 text-rose-500" />
          </div>
          <div
            data-testid="kpi-month-spending"
            className="mt-2 text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400"
          >
            {formatCurrency(data.this_month.total_spending)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Last month: {formatCurrency(data.last_month.total_spending)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>This Month Net Profit</span>
            <span className="text-[11px] font-semibold text-blue-500">NET</span>
          </div>
          <div
            data-testid="kpi-month-profit"
            className={`mt-2 text-2xl font-bold tabular-nums ${
              data.this_month.net_profit >= 0
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatSignedCad(data.this_month.net_profit)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Last month: {formatSignedCad(data.last_month.net_profit)}
          </div>
        </div>
      </div>

      {/* Row 1: This Week's Transactions + Budget Limit Tracker (Groceries & others) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">This Week&apos;s Transactions</h3>
            <span className="text-xs text-slate-400">
              {data.weekly_transactions.length} entries since Monday
            </span>
          </div>
          {data.weekly_transactions.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-sm text-slate-400">
              No transactions recorded this week yet.
            </div>
          ) : (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2 font-medium">ID</th>
                    <th className="px-2.5 py-2 font-medium">Account</th>
                    <th className="px-2.5 py-2 font-medium text-right">Amount CAD</th>
                    <th className="px-2.5 py-2 font-medium">At</th>
                    <th className="px-2.5 py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.weekly_transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-2.5 py-2 tabular-nums text-slate-400">#{tx.id}</td>
                      <td className="px-2.5 py-2 font-medium">{tx.account_name}</td>
                      <td
                        className={`px-2.5 py-2 text-right font-semibold tabular-nums ${
                          tx.missing_fx
                            ? 'text-amber-600'
                            : (tx.amount_cad ?? 0) < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {tx.missing_fx ? 'Missing FX' : formatSignedCad(tx.amount_cad)}
                      </td>
                      <td className="px-2.5 py-2 text-slate-700 dark:text-slate-300">
                        {tx.receiver || tx.category_name}
                      </td>
                      <td className="max-w-[160px] truncate px-2.5 py-2 text-slate-500 dark:text-slate-400">
                        {tx.note || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">
                {activeBudget ? `${activeBudget.category_name} Monthly Limit` : 'Monthly Limit Tracker'}
              </h3>
              {activeBudget && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                    {formatCurrency(activeBudget.total_spent)}
                  </span>{' '}
                  of{' '}
                  <span className="tabular-nums font-semibold">
                    {formatCurrency(activeBudget.monthly_limit)}
                  </span>{' '}
                  ({activeBudget.percent_used}%)
                </p>
              )}
            </div>
            {data.budget_trackers.length > 1 && (
              <select
                aria-label="Budget category"
                value={selectedBudgetIdx}
                onChange={(e) => setSelectedBudgetIdx(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {data.budget_trackers.map((bt, idx) => (
                  <option key={bt.category_id} value={idx}>
                    {bt.category_name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeBudget && activeBudget.points.length > 0 ? (
            <EChart option={budgetOption} height={240} />
          ) : (
            <div className="flex h-52 items-center justify-center text-sm text-slate-400">
              {activeBudget
                ? `No ${activeBudget.category_name} spending recorded this month yet.`
                : 'Set a Monthly Limit on any category to track it here.'}
            </div>
          )}
        </section>
      </div>

      {/* Row 2: This Month & Last Month Accumulated */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">This Month&apos;s Transactions Accumulated</h3>
            <span className="text-xs tabular-nums text-slate-400">
              {data.this_month.start_date} → {data.this_month.end_date}
            </span>
          </div>
          {data.this_month.points.length > 0 ? (
            <EChart option={thisMonthOption} height={270} />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No transactions this month.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Last Month&apos;s Transactions Accumulated</h3>
            <span className="text-xs tabular-nums text-slate-400">
              {data.last_month.start_date} → {data.last_month.end_date}
            </span>
          </div>
          {data.last_month.points.length > 0 ? (
            <EChart option={lastMonthOption} height={270} />
          ) : (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              No transactions last month.
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Custom Range Accumulated + Per-Category Breakdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Custom Range Transactions Accumulated</h3>
              <p className="text-xs text-slate-400">
                Profit:{' '}
                <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  {formatSignedCad(data.custom_range.net_profit)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                aria-label="Custom range start"
                data-testid="custom-range-start"
                value={settings.custom_range_start}
                onChange={(e) => void onUpdateSettings({ custom_range_start: e.target.value })}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="Custom range end"
                data-testid="custom-range-end"
                value={settings.custom_range_end || data.as_of_date}
                onChange={(e) => void onUpdateSettings({ custom_range_end: e.target.value })}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          {data.custom_range.points.length > 0 ? (
            <EChart option={customRangeOption} height={290} />
          ) : (
            <div className="flex h-72 items-center justify-center text-sm text-slate-400">
              No transactions in selected custom range.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Per-Category Breakdown</h3>
              <p className="text-xs text-slate-400">
                Total spending:{' '}
                <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  {formatCurrency(data.category_breakdown.total_spending)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                aria-label="Breakdown from"
                data-testid="cat-breakdown-from"
                value={settings.category_breakdown_from}
                onChange={(e) => void onUpdateSettings({ category_breakdown_from: e.target.value })}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                aria-label="Breakdown to"
                data-testid="cat-breakdown-to"
                value={settings.category_breakdown_to}
                onChange={(e) => void onUpdateSettings({ category_breakdown_to: e.target.value })}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
          {data.category_breakdown.items.length > 0 ? (
            <EChart
              option={pieOption}
              height={290}
              onChartClick={(params) => {
                const match = data.category_breakdown.items.find(
                  (i) => i.category_name === params.name,
                );
                if (match) onDrillToCategory(match.category_id);
              }}
            />
          ) : (
            <div className="flex h-72 items-center justify-center text-sm text-slate-400">
              No expenses in selected range.
            </div>
          )}
        </section>
      </div>

      {/* Row 4: Monthly Spending by Category (Stacked Bar) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Monthly Spending by Category</h3>
            <p className="text-xs text-slate-400">
              Stacked expenses per month · Categories below the cutoff threshold are hidden
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">Months:</span>
              <input
                type="number"
                min={1}
                max={36}
                aria-label="Number of months"
                data-testid="monthly-months-input"
                value={settings.monthly_chart_months}
                onChange={(e) => {
                  const n = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(n) && n >= 1 && n <= 36) {
                    void onUpdateSettings({ monthly_chart_months: n });
                  }
                }}
                className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-slate-500">Min cutoff ($):</span>
              <input
                type="number"
                min={0}
                step={10}
                aria-label="Minimum category cutoff"
                data-testid="monthly-cutoff-input"
                value={settings.monthly_chart_min_cutoff}
                onChange={(e) => {
                  const n = Number.parseFloat(e.target.value);
                  if (Number.isFinite(n) && n >= 0) {
                    void onUpdateSettings({ monthly_chart_min_cutoff: n });
                  }
                }}
                className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 tabular-nums dark:border-slate-700 dark:bg-slate-950"
              />
            </label>
          </div>
        </div>
        {data.monthly_by_category.series.length > 0 ? (
          <EChart option={monthlyStackedOption} height={340} />
        ) : (
          <div className="flex h-72 items-center justify-center text-sm text-slate-400">
            No category spending above cutoff in the last {settings.monthly_chart_months} months.
          </div>
        )}
      </section>
    </div>
  );
}
