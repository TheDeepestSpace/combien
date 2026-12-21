import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  Coins,
  Database,
  FolderUp,
  LayoutDashboard,
  Moon,
  RotateCcw,
  Sun,
  Tags,
  Wallet,
} from 'lucide-react';
import { IS_DEMO_MODE } from '../api/client';

export type NavTab =
  | 'dashboard'
  | 'transactions'
  | 'accounts'
  | 'categories'
  | 'currencies'
  | 'io';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  missingFxCount: number;
  darkMode: boolean;
  onToggleDark: () => void;
  onResetDemo?: () => Promise<void>;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'categories', label: 'Categories', icon: Tags },
  { id: 'currencies', label: 'Currencies', icon: Coins },
  { id: 'io', label: 'Import & Export', icon: FolderUp },
];

export function Layout({
  activeTab,
  onSelectTab,
  missingFxCount,
  darkMode,
  onToggleDark,
  onResetDemo,
  children,
}: LayoutProps) {
  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              combien<span className="text-emerald-600">?</span>
            </h1>
            <p className="text-[11px] font-medium text-slate-400">Personal Finance Ledger</p>
          </div>
          <button
            type="button"
            aria-label="Toggle theme"
            data-testid="theme-toggle"
            onClick={onToggleDark}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.id === 'currencies' && missingFxCount > 0 && (
                  <span
                    data-testid="nav-missing-fx-badge"
                    className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                  >
                    {missingFxCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-950 dark:text-slate-400">
            <Database className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <div className="leading-tight">
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                {IS_DEMO_MODE ? 'Browser SQLite (WASM)' : '100% Local SQLite'}
              </div>
              <div className="text-[11px]">
                {IS_DEMO_MODE ? 'Interactive Demo · Local only' : 'Base CAD · Zero external APIs'}
              </div>
            </div>
          </div>
          {IS_DEMO_MODE && onResetDemo && (
            <button
              type="button"
              data-testid="reset-demo-btn"
              onClick={() => void onResetDemo()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo Data
            </button>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-x-hidden px-6 py-6 lg:px-8">{children}</main>
    </div>
  );
}
