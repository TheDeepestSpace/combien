from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


# --- Accounts ---


class AccountCreate(StrictModel):
    name: str = Field(min_length=1, max_length=200)
    currency: str = Field(default="CAD", min_length=3, max_length=10)
    profile_id: str | None = Field(default=None, max_length=100)

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str) -> str:
        return v.strip().upper()


class AccountUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    currency: str | None = Field(default=None, min_length=3, max_length=10)
    profile_id: str | None = Field(default=None, max_length=100)

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str | None) -> str | None:
        return v.strip().upper() if v is not None else None


class AccountOut(StrictModel):
    id: int
    name: str
    currency: str
    profile_id: str | None
    running_total: float
    running_total_with_exclusions: float
    running_total_with_exclusions_cad: float | None
    missing_fx_count: int


class AccountsSummaryOut(StrictModel):
    accounts: list[AccountOut]
    total_cad: float
    missing_fx_count: int


# --- Categories ---


class CategoryCreate(StrictModel):
    name: str = Field(min_length=1, max_length=200)
    monthly_limit: float | None = Field(default=None, ge=0)


class CategoryUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    monthly_limit: float | None = Field(default=None, ge=0)
    clear_monthly_limit: bool = False


class CategoryOut(StrictModel):
    id: int
    name: str
    monthly_limit: float | None
    current_month_spent_cad: float = 0.0
    transaction_count: int = 0


# --- Currencies / Exchange Rates ---


class ExchangeRateCreate(StrictModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    currency: str = Field(min_length=3, max_length=10)
    price_for_1_cad: float = Field(gt=0)

    @field_validator("currency")
    @classmethod
    def upper_currency(cls, v: str) -> str:
        val = v.strip().upper()
        if val == "CAD":
            raise ValueError("Base currency CAD always has an implicit rate of 1.0")
        return val


class ExchangeRateOut(StrictModel):
    date_currency: str
    date: str
    currency: str
    price_for_1_cad: float


class MissingExchangeRate(StrictModel):
    date: str
    currency: str
    transaction_count: int


class CurrenciesResponse(StrictModel):
    rates: list[ExchangeRateOut]
    missing_rates: list[MissingExchangeRate]


# --- Transactions ---


class TransactionCreate(StrictModel):
    account_id: int
    amount: float
    timestamp: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2})?$")
    category_id: int
    note: str = Field(default="", max_length=1000)
    exclude_from_report: bool = False
    exclude_from_total: bool = False
    receiver: str = Field(default="", max_length=300)

    @field_validator("timestamp")
    @classmethod
    def normalize_timestamp(cls, v: str) -> str:
        s = v.strip().replace("T", " ")
        if len(s) == 10:
            return f"{s} 00:00:00"
        return s


class TransactionUpdate(StrictModel):
    account_id: int | None = None
    amount: float | None = None
    timestamp: str | None = Field(
        default=None, pattern=r"^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2})?$"
    )
    category_id: int | None = None
    note: str | None = Field(default=None, max_length=1000)
    exclude_from_report: bool | None = None
    exclude_from_total: bool | None = None
    receiver: str | None = Field(default=None, max_length=300)

    @field_validator("timestamp")
    @classmethod
    def normalize_timestamp(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip().replace("T", " ")
        if len(s) == 10:
            return f"{s} 00:00:00"
        return s


class TransferCreate(StrictModel):
    from_account_id: int
    to_account_id: int
    from_amount: float = Field(gt=0)
    to_amount: float = Field(gt=0)
    timestamp: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2})?$")
    category_id: int
    note: str = Field(default="", max_length=1000)
    exclude_from_report: bool = True

    @field_validator("timestamp")
    @classmethod
    def normalize_timestamp(cls, v: str) -> str:
        s = v.strip().replace("T", " ")
        if len(s) == 10:
            return f"{s} 00:00:00"
        return s


class TransactionOut(StrictModel):
    id: int
    account_id: int
    account_name: str
    account_currency: str
    amount: float
    amount_cad: float | None
    missing_fx: bool
    timestamp: str
    category_id: int
    category_name: str
    note: str
    exclude_from_report: bool
    exclude_from_total: bool
    receiver: str


class TransactionsPageOut(StrictModel):
    items: list[TransactionOut]
    total_count: int
    limit: int
    offset: int


# --- Dashboard & Analytics ---


class WeeklyTransactionOut(StrictModel):
    id: int
    account_id: int
    account_name: str
    amount: float
    amount_cad: float | None
    currency: str
    timestamp: str
    category_name: str
    note: str
    receiver: str
    missing_fx: bool


class BudgetLimitPoint(StrictModel):
    timestamp: str
    date: str
    cumulative_spent: float
    limit: float


class BudgetTrackerOut(StrictModel):
    category_id: int
    category_name: str
    monthly_limit: float
    total_spent: float
    percent_used: float
    points: list[BudgetLimitPoint]


class AccumulatedPoint(StrictModel):
    timestamp: str
    date: str
    income: float | None
    spending: float | None
    income_running: float
    spending_running: float
    profit: float


class AccumulatedSeriesOut(StrictModel):
    start_date: str
    end_date: str
    total_income: float
    total_spending: float
    net_profit: float
    missing_fx_count: int
    points: list[AccumulatedPoint]


class CategoryBreakdownItem(StrictModel):
    category_id: int
    category_name: str
    amount_cad: float
    percentage: float


class CategoryBreakdownOut(StrictModel):
    from_date: str
    to_date: str
    total_spending: float
    missing_fx_count: int
    items: list[CategoryBreakdownItem]


class MonthlyCategorySeries(StrictModel):
    category_id: int
    category_name: str
    values: list[float]
    total: float


class MonthlyCategoryBreakdownOut(StrictModel):
    months: list[str]
    month_keys: list[str]
    num_months: int
    min_cutoff: float
    missing_fx_count: int
    series: list[MonthlyCategorySeries]


class DashboardOut(StrictModel):
    as_of_date: str
    net_worth_cad: float
    accounts_missing_fx_count: int
    weekly_transactions: list[WeeklyTransactionOut]
    budget_trackers: list[BudgetTrackerOut]
    this_month: AccumulatedSeriesOut
    last_month: AccumulatedSeriesOut
    custom_range: AccumulatedSeriesOut
    category_breakdown: CategoryBreakdownOut
    monthly_by_category: MonthlyCategoryBreakdownOut


# --- Settings ---


class SettingsOut(StrictModel):
    custom_range_start: str
    custom_range_end: str
    category_breakdown_from: str
    category_breakdown_to: str
    monthly_chart_months: int
    monthly_chart_min_cutoff: float


class SettingsUpdate(StrictModel):
    custom_range_start: str | None = None
    custom_range_end: str | None = None
    category_breakdown_from: str | None = None
    category_breakdown_to: str | None = None
    monthly_chart_months: int | None = Field(default=None, ge=1, le=60)
    monthly_chart_min_cutoff: float | None = Field(default=None, ge=0)


# --- Import / Export ---


class XlsmPreviewOut(StrictModel):
    accounts_count: int
    categories_count: int
    currencies_count: int
    transactions_count: int
    orphan_account_ids: list[int]
    orphan_category_ids: list[int]
    missing_fx_rates: list[MissingExchangeRate]
    cad_discrepancies_count: int
    warnings: list[str]
    sample_transactions: list[dict[str, str | float | int | bool | None]]


class XlsmImportResultOut(StrictModel):
    accounts_imported: int
    categories_imported: int
    currencies_imported: int
    transactions_imported: int
    placeholder_accounts_created: list[int]
    warnings: list[str]


class CsvColumnMapping(StrictModel):
    date_column: str
    amount_column: str
    receiver_column: str | None = None
    note_column: str | None = None
    category_column: str | None = None
    invert_sign: bool = False
    date_format: str = ""
    default_account_id: int
    default_category_id: int
    skip_duplicates: bool = True


class CsvPreviewOut(StrictModel):
    headers: list[str]
    total_rows: int
    sample_rows: list[dict[str, str]]
    detected_delimiter: str


class CsvImportResultOut(StrictModel):
    imported_count: int
    skipped_duplicates: int
    error_rows: list[str]


ImportMode = Literal["replace", "append"]


# --- Bank CSV import batches (uncommitted staging) ---


class ImportRowOut(StrictModel):
    id: int
    line_number: int
    src_date: str
    src_description: str
    src_amount: float
    src_balance: float | None
    timestamp: str
    amount: float
    category_id: int | None
    receiver: str
    note: str
    include: bool
    duplicate_of: int | None
    suggested_category_id: int | None
    suggested_receiver: str | None


class ImportBatchSummaryOut(StrictModel):
    id: int
    account_id: int
    account_name: str
    bank_format: str
    filename: str
    created_at: str
    row_count: int
    duplicate_count: int


class ImportBatchOut(ImportBatchSummaryOut):
    rows: list[ImportRowOut]


class ImportRowUpdate(StrictModel):
    timestamp: str | None = Field(
        default=None, pattern=r"^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}:\d{2})?$"
    )
    amount: float | None = None
    category_id: int | None = None
    receiver: str | None = Field(default=None, max_length=300)
    note: str | None = Field(default=None, max_length=1000)
    include: bool | None = None

    @field_validator("timestamp")
    @classmethod
    def normalize_timestamp(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip().replace("T", " ")
        if len(s) == 10:
            return f"{s} 00:00:00"
        return s


class ImportRowsBulkUpdate(StrictModel):
    row_ids: list[int] = Field(min_length=1)
    category_id: int | None = None
    receiver: str | None = Field(default=None, max_length=300)
    note: str | None = Field(default=None, max_length=1000)


class BankFormatOut(StrictModel):
    key: str
    label: str


class ImportCommitOut(StrictModel):
    committed_count: int
    skipped_count: int
