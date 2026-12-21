import { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { Layout, type NavTab } from './components/Layout';
import { AccountsPage } from './pages/AccountsPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { CurrenciesPage } from './pages/CurrenciesPage';
import { DashboardPage } from './pages/DashboardPage';
import { ImportExportPage } from './pages/ImportExportPage';
import { TransactionsPage } from './pages/TransactionsPage';
import type {
  AccountsSummary,
  AppSettings,
  Category,
  CurrenciesResponse,
  DashboardData,
} from './types/finance';

const INITIAL_SETTINGS: AppSettings = {
  custom_range_start: '2020-02-01',
  custom_range_end: '',
  category_breakdown_from: '2023-01-01',
  category_breakdown_to: '2030-01-01',
  monthly_chart_months: 7,
  monthly_chart_min_cutoff: 0,
};

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('combien_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [asOfDate, setAsOfDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [accountsSummary, setAccountsSummary] = useState<AccountsSummary>({
    accounts: [],
    total_cad: 0,
    missing_fx_count: 0,
  });
  const [categories, setCategories] = useState<Category[]>([]);
  const [currencies, setCurrencies] = useState<CurrenciesResponse>({
    rates: [],
    missing_rates: [],
  });
  const [settings, setSettings] = useState<AppSettings>(INITIAL_SETTINGS);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);

  const [drillCategoryId, setDrillCategoryId] = useState<number | null>(null);
  const [prefillRate, setPrefillRate] = useState<{ date: string; currency: string } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('combien_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  const refreshAll = useCallback(async () => {
    const [health, accts, cats, curs, setts, dash] = await Promise.all([
      api.health(),
      api.getAccounts(),
      api.getCategories(),
      api.getCurrencies(),
      api.getSettings(),
      api.getDashboard(),
    ]);
    setAsOfDate(health.as_of_date);
    setAccountsSummary(accts);
    setCategories(cats);
    setCurrencies(curs);
    setSettings(setts);
    setDashboard(dash);
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  async function handleUpdateSettings(patch: Partial<AppSettings>) {
    setSettings((prev) => ({ ...prev, ...patch }));
    await api.updateSettings(patch);
    const dash = await api.getDashboard();
    setDashboard(dash);
  }

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      missingFxCount={currencies.missing_rates.length}
      darkMode={darkMode}
      onToggleDark={() => setDarkMode((d) => !d)}
      onResetDemo={async () => {
        await api.resetDemo();
        await refreshAll();
      }}
    >
      {activeTab === 'dashboard' && (
        <DashboardPage
          data={dashboard}
          settings={settings}
          darkMode={darkMode}
          onUpdateSettings={handleUpdateSettings}
          onDrillToCategory={(cid) => {
            setDrillCategoryId(cid);
            setActiveTab('transactions');
          }}
          onJumpToCurrencies={() => setActiveTab('currencies')}
        />
      )}

      {activeTab === 'transactions' && (
        <TransactionsPage
          accounts={accountsSummary.accounts}
          categories={categories}
          rates={currencies.rates}
          defaultDate={asOfDate}
          initialCategoryFilter={drillCategoryId}
          onClearInitialCategoryFilter={() => setDrillCategoryId(null)}
          onDataChanged={refreshAll}
          onJumpToAddRate={(d, curr) => {
            setPrefillRate({ date: d, currency: curr });
            setActiveTab('currencies');
          }}
        />
      )}

      {activeTab === 'accounts' && (
        <AccountsPage summary={accountsSummary} onChanged={refreshAll} />
      )}

      {activeTab === 'categories' && (
        <CategoriesPage categories={categories} onChanged={refreshAll} />
      )}

      {activeTab === 'currencies' && (
        <CurrenciesPage
          data={currencies}
          defaultDate={asOfDate}
          prefillRate={prefillRate}
          onClearPrefill={() => setPrefillRate(null)}
          onChanged={refreshAll}
        />
      )}

      {activeTab === 'io' && (
        <ImportExportPage
          accounts={accountsSummary.accounts}
          categories={categories}
          onImported={refreshAll}
        />
      )}
    </Layout>
  );
}
export default App;
