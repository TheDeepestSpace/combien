export interface Account {
  id: number;
  name: string;
  currency: string;
  profile_id: string | null;
  running_total: number;
  running_total_with_exclusions: number;
  running_total_with_exclusions_cad: number | null;
  missing_fx_count: number;
}

export interface AccountsSummary {
  accounts: Account[];
  total_cad: number;
  missing_fx_count: number;
}

export interface Category {
  id: number;
  name: string;
  monthly_limit: number | null;
  current_month_spent_cad: number;
  transaction_count: number;
}

export interface ExchangeRate {
  date_currency: string;
  date: string;
  currency: string;
  price_for_1_cad: number;
}

export interface MissingExchangeRate {
  date: string;
  currency: string;
  transaction_count: number;
}

export interface CurrenciesResponse {
  rates: ExchangeRate[];
  missing_rates: MissingExchangeRate[];
}

export interface Transaction {
  id: number;
  account_id: number;
  account_name: string;
  account_currency: string;
  amount: number;
  amount_cad: number | null;
  missing_fx: boolean;
  timestamp: string;
  category_id: number;
  category_name: string;
  note: string;
  exclude_from_report: boolean;
  exclude_from_total: boolean;
  receiver: string;
}

export interface TransactionsPage {
  items: Transaction[];
  total_count: number;
  limit: number;
  offset: number;
}

export interface WeeklyTransaction {
  id: number;
  account_id: number;
  account_name: string;
  amount: number;
  amount_cad: number | null;
  currency: string;
  timestamp: string;
  category_name: string;
  note: string;
  receiver: string;
  missing_fx: boolean;
}

export interface BudgetLimitPoint {
  timestamp: string;
  date: string;
  cumulative_spent: number;
  limit: number;
}

export interface BudgetTracker {
  category_id: number;
  category_name: string;
  monthly_limit: number;
  total_spent: number;
  percent_used: number;
  points: BudgetLimitPoint[];
}

export interface AccumulatedPoint {
  timestamp: string;
  date: string;
  income: number | null;
  spending: number | null;
  income_running: number;
  spending_running: number;
  profit: number;
}

export interface AccumulatedSeries {
  start_date: string;
  end_date: string;
  total_income: number;
  total_spending: number;
  net_profit: number;
  missing_fx_count: number;
  points: AccumulatedPoint[];
}

export interface CategoryBreakdownItem {
  category_id: number;
  category_name: string;
  amount_cad: number;
  percentage: number;
}

export interface CategoryBreakdown {
  from_date: string;
  to_date: string;
  total_spending: number;
  missing_fx_count: number;
  items: CategoryBreakdownItem[];
}

export interface MonthlyCategorySeries {
  category_id: number;
  category_name: string;
  values: number[];
  total: number;
}

export interface MonthlyCategoryBreakdown {
  months: string[];
  month_keys: string[];
  num_months: number;
  min_cutoff: number;
  missing_fx_count: number;
  series: MonthlyCategorySeries[];
}

export interface DashboardData {
  as_of_date: string;
  net_worth_cad: number;
  accounts_missing_fx_count: number;
  weekly_transactions: WeeklyTransaction[];
  budget_trackers: BudgetTracker[];
  this_month: AccumulatedSeries;
  last_month: AccumulatedSeries;
  custom_range: AccumulatedSeries;
  category_breakdown: CategoryBreakdown;
  monthly_by_category: MonthlyCategoryBreakdown;
}

export interface AppSettings {
  custom_range_start: string;
  custom_range_end: string;
  category_breakdown_from: string;
  category_breakdown_to: string;
  monthly_chart_months: number;
  monthly_chart_min_cutoff: number;
}

export interface XlsmPreview {
  accounts_count: number;
  categories_count: number;
  currencies_count: number;
  transactions_count: number;
  orphan_account_ids: number[];
  orphan_category_ids: number[];
  missing_fx_rates: MissingExchangeRate[];
  cad_discrepancies_count: number;
  warnings: string[];
  sample_transactions: Array<Record<string, string | number | boolean | null>>;
}

export interface XlsmImportResult {
  accounts_imported: number;
  categories_imported: number;
  currencies_imported: number;
  transactions_imported: number;
  placeholder_accounts_created: number[];
  warnings: string[];
}

export interface CsvPreview {
  headers: string[];
  total_rows: number;
  sample_rows: Array<Record<string, string>>;
  detected_delimiter: string;
}

export interface CsvImportResult {
  imported_count: number;
  skipped_duplicates: number;
  error_rows: string[];
}

export interface CsvColumnMapping {
  date_column: string;
  amount_column: string;
  receiver_column?: string | null;
  note_column?: string | null;
  category_column?: string | null;
  invert_sign: boolean;
  date_format: string;
  default_account_id: number;
  default_category_id: number;
  skip_duplicates: boolean;
}

export interface ImportRow {
  id: number;
  line_number: number;
  src_date: string;
  src_description: string;
  src_amount: number;
  src_balance: number | null;
  timestamp: string;
  amount: number;
  category_id: number | null;
  receiver: string;
  note: string;
  include: boolean;
  duplicate_of: number | null;
  suggested_category_id: number | null;
  suggested_receiver: string | null;
}

export interface ImportBatchSummary {
  id: number;
  account_id: number;
  account_name: string;
  bank_format: string;
  filename: string;
  created_at: string;
  row_count: number;
  duplicate_count: number;
}

export interface ImportBatch extends ImportBatchSummary {
  rows: ImportRow[];
}

export interface ImportRowPatch {
  timestamp?: string;
  amount?: number;
  category_id?: number | null;
  receiver?: string;
  note?: string;
  include?: boolean;
}

export interface ImportCommitResult {
  committed_count: number;
  skipped_count: number;
}
