import type {
  Account,
  AccountsSummary,
  AppSettings,
  Category,
  CsvColumnMapping,
  CsvImportResult,
  CsvPreview,
  CurrenciesResponse,
  DashboardData,
  ExchangeRate,
  ImportBatch,
  ImportBatchSummary,
  ImportCommitResult,
  ImportRowPatch,
  Transaction,
  TransactionsPage,
  XlsmImportResult,
  XlsmPreview,
} from '../types/finance';

export const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

async function getWasm() {
  const mod = await import('./wasmBackend');
  return mod.wasmBackend;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.headers as Record<string, string> | undefined), 'X-Requested-With': 'combien' },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // keep status fallback
    }
    throw new Error(detail);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export const api = {
  health: async () =>
    IS_DEMO_MODE
      ? (await getWasm()).health()
      : request<{ status: string; as_of_date: string }>('/api/health'),

  // Accounts
  getAccounts: async () =>
    IS_DEMO_MODE ? (await getWasm()).getAccounts() : request<AccountsSummary>('/api/accounts'),
  createAccount: async (payload: { name: string; currency: string; profile_id?: string | null }) =>
    IS_DEMO_MODE
      ? (await getWasm()).createAccount(payload)
      : request<Account>('/api/accounts', jsonInit('POST', payload)),
  updateAccount: async (
    id: number,
    payload: { name?: string; currency?: string; profile_id?: string | null },
  ) =>
    IS_DEMO_MODE
      ? (await getWasm()).updateAccount(id, payload)
      : request<Account>(`/api/accounts/${id}`, jsonInit('PATCH', payload)),
  deleteAccount: async (id: number) =>
    IS_DEMO_MODE
      ? (await getWasm()).deleteAccount(id)
      : request<void>(`/api/accounts/${id}`, { method: 'DELETE' }),

  // Categories
  getCategories: async () =>
    IS_DEMO_MODE ? (await getWasm()).getCategories() : request<Category[]>('/api/categories'),
  createCategory: async (payload: { name: string; monthly_limit?: number | null }) =>
    IS_DEMO_MODE
      ? (await getWasm()).createCategory(payload)
      : request<Category>('/api/categories', jsonInit('POST', payload)),
  updateCategory: async (
    id: number,
    payload: { name?: string; monthly_limit?: number | null; clear_monthly_limit?: boolean },
  ) =>
    IS_DEMO_MODE
      ? (await getWasm()).updateCategory(id, payload)
      : request<Category>(`/api/categories/${id}`, jsonInit('PATCH', payload)),
  deleteCategory: async (id: number) =>
    IS_DEMO_MODE
      ? (await getWasm()).deleteCategory(id)
      : request<void>(`/api/categories/${id}`, { method: 'DELETE' }),

  // Currencies
  getCurrencies: async () =>
    IS_DEMO_MODE
      ? (await getWasm()).getCurrencies()
      : request<CurrenciesResponse>('/api/currencies'),
  upsertCurrency: async (payload: { date: string; currency: string; price_for_1_cad: number }) =>
    IS_DEMO_MODE
      ? (await getWasm()).upsertCurrency(payload)
      : request<ExchangeRate>('/api/currencies', jsonInit('PUT', payload)),
  deleteCurrency: async (date: string, currency: string) =>
    IS_DEMO_MODE
      ? (await getWasm()).deleteCurrency(date, currency)
      : request<void>(
          `/api/currencies/${encodeURIComponent(date)}/${encodeURIComponent(currency)}`,
          { method: 'DELETE' },
        ),

  // Transactions
  getTransactions: async (params?: {
    account_id?: number;
    category_id?: number;
    date_from?: string;
    date_to?: string;
    search?: string;
    only_missing_fx?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    if (IS_DEMO_MODE) {
      return (await getWasm()).getTransactions(params);
    }
    const qs = new URLSearchParams();
    if (params) {
      if (params.account_id !== undefined) qs.set('account_id', String(params.account_id));
      if (params.category_id !== undefined) qs.set('category_id', String(params.category_id));
      if (params.date_from) qs.set('date_from', params.date_from);
      if (params.date_to) qs.set('date_to', params.date_to);
      if (params.search) qs.set('search', params.search);
      if (params.only_missing_fx) qs.set('only_missing_fx', 'true');
      if (params.limit !== undefined) qs.set('limit', String(params.limit));
      if (params.offset !== undefined) qs.set('offset', String(params.offset));
    }
    const q = qs.toString();
    return request<TransactionsPage>(`/api/transactions${q ? `?${q}` : ''}`);
  },
  createTransaction: async (payload: {
    account_id: number;
    amount: number;
    timestamp: string;
    category_id: number;
    note?: string;
    exclude_from_report?: boolean;
    exclude_from_total?: boolean;
    receiver?: string;
  }) =>
    IS_DEMO_MODE
      ? (await getWasm()).createTransaction(payload)
      : request<Transaction>('/api/transactions', jsonInit('POST', payload)),
  createTransfer: async (payload: {
    from_account_id: number;
    to_account_id: number;
    from_amount: number;
    to_amount: number;
    timestamp: string;
    category_id: number;
    note?: string;
    exclude_from_report?: boolean;
  }) =>
    IS_DEMO_MODE
      ? (await getWasm()).createTransfer(payload)
      : request<Transaction[]>('/api/transactions/transfer', jsonInit('POST', payload)),
  updateTransaction: async (
    id: number,
    payload: Partial<{
      account_id: number;
      amount: number;
      timestamp: string;
      category_id: number;
      note: string;
      exclude_from_report: boolean;
      exclude_from_total: boolean;
      receiver: string;
    }>,
  ) =>
    IS_DEMO_MODE
      ? (await getWasm()).updateTransaction(id, payload)
      : request<Transaction>(`/api/transactions/${id}`, jsonInit('PATCH', payload)),
  deleteTransaction: async (id: number) =>
    IS_DEMO_MODE
      ? (await getWasm()).deleteTransaction(id)
      : request<void>(`/api/transactions/${id}`, { method: 'DELETE' }),

  // Dashboard & Settings
  getSettings: async () =>
    IS_DEMO_MODE ? (await getWasm()).getSettings() : request<AppSettings>('/api/settings'),
  updateSettings: async (payload: Partial<AppSettings>) =>
    IS_DEMO_MODE
      ? (await getWasm()).updateSettings(payload)
      : request<AppSettings>('/api/settings', jsonInit('PATCH', payload)),
  getDashboard: async (params?: {
    custom_start?: string;
    custom_end?: string;
    cat_from?: string;
    cat_to?: string;
    monthly_months?: number;
    monthly_cutoff?: number;
  }) => {
    if (IS_DEMO_MODE) {
      return (await getWasm()).getDashboard();
    }
    const qs = new URLSearchParams();
    if (params) {
      if (params.custom_start) qs.set('custom_start', params.custom_start);
      if (params.custom_end !== undefined) qs.set('custom_end', params.custom_end);
      if (params.cat_from) qs.set('cat_from', params.cat_from);
      if (params.cat_to) qs.set('cat_to', params.cat_to);
      if (params.monthly_months !== undefined)
        qs.set('monthly_months', String(params.monthly_months));
      if (params.monthly_cutoff !== undefined)
        qs.set('monthly_cutoff', String(params.monthly_cutoff));
    }
    const q = qs.toString();
    return request<DashboardData>(`/api/dashboard${q ? `?${q}` : ''}`);
  },

  // Import / Export
  previewXlsm: async (file: File): Promise<XlsmPreview> => {
    if (IS_DEMO_MODE) {
      throw new Error(
        'Excel (.xlsm) workbook migration requires the local Docker container. CSV import and SQLite/CSV exports work natively in the browser demo.',
      );
    }
    const fd = new FormData();
    fd.append('file', file);
    return request<XlsmPreview>('/api/io/xlsm/preview', { method: 'POST', body: fd });
  },
  importXlsm: async (
    file: File,
    mode: 'replace' | 'append',
    createPlaceholders: boolean,
  ): Promise<XlsmImportResult> => {
    if (IS_DEMO_MODE) {
      throw new Error('Excel (.xlsm) import is only available in the self-hosted Docker container.');
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mode', mode);
    fd.append('create_placeholders', String(createPlaceholders));
    return request<XlsmImportResult>('/api/io/xlsm/import', { method: 'POST', body: fd });
  },
  previewCsv: async (file: File) => {
    if (IS_DEMO_MODE) {
      return (await getWasm()).previewCsv(file);
    }
    const fd = new FormData();
    fd.append('file', file);
    return request<CsvPreview>('/api/io/csv/preview', { method: 'POST', body: fd });
  },
  importCsv: async (file: File, mapping: CsvColumnMapping) => {
    if (IS_DEMO_MODE) {
      return (await getWasm()).importCsv(file, mapping);
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('mapping_json', JSON.stringify(mapping));
    return request<CsvImportResult>('/api/io/csv/import', { method: 'POST', body: fd });
  },

  // Bank statement imports (uncommitted batches reviewed in a modal)
  listPendingImports: async (): Promise<ImportBatchSummary[]> =>
    IS_DEMO_MODE ? [] : request<ImportBatchSummary[]>('/api/imports'),
  createImport: async (
    file: File,
    accountId: number,
    defaultCategoryId: number | null,
  ): Promise<ImportBatch> => {
    if (IS_DEMO_MODE) {
      throw new Error('Bank statement import is only available in the self-hosted Docker container.');
    }
    const fd = new FormData();
    fd.append('file', file);
    fd.append('account_id', String(accountId));
    if (defaultCategoryId) fd.append('default_category_id', String(defaultCategoryId));
    return request<ImportBatch>('/api/imports', { method: 'POST', body: fd });
  },
  getImport: async (batchId: number) => request<ImportBatch>(`/api/imports/${batchId}`),
  updateImportRow: async (batchId: number, rowId: number, patch: ImportRowPatch) =>
    request<ImportBatch>(`/api/imports/${batchId}/rows/${rowId}`, jsonInit('PATCH', patch)),
  updateImportRows: async (
    batchId: number,
    rowIds: number[],
    patch: { category_id?: number; receiver?: string; note?: string },
  ) =>
    request<ImportBatch>(
      `/api/imports/${batchId}/rows`,
      jsonInit('PATCH', { row_ids: rowIds, ...patch }),
    ),
  discardImportRow: async (batchId: number, rowId: number) =>
    request<void>(`/api/imports/${batchId}/rows/${rowId}`, { method: 'DELETE' }),
  discardImport: async (batchId: number) =>
    request<void>(`/api/imports/${batchId}`, { method: 'DELETE' }),
  commitImport: async (batchId: number) =>
    request<ImportCommitResult>(`/api/imports/${batchId}/commit`, { method: 'POST' }),

  // Demo-only helpers
  resetDemo: async () => {
    if (IS_DEMO_MODE) {
      await (await getWasm()).resetDemo();
    }
  },
  downloadSqliteDemo: async () => {
    const bytes = await (await getWasm()).exportSqliteBytes();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/x-sqlite3' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'combien_demo.db';
    a.click();
    URL.revokeObjectURL(url);
  },
  downloadCsvDemo: async () => {
    const csv = await (await getWasm()).exportCsvText();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'combien_transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  },
};
