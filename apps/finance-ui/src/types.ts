export type AccountType = 'cash' | 'bank' | 'credit' | 'loan' | 'investment';
export type CategoryKind = 'income' | 'expense' | 'adjust';
export type TransactionKind = 'income' | 'expense' | 'transfer' | 'adjust';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  openingBalanceMinor: number;
  archived: boolean;
  sort: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountView extends Account {
  balanceMinor: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  hidden: boolean;
  archived: boolean;
  sort: number;
  parentId?: string | null;
}

export interface PostingView {
  accountId?: string;
  accountName?: string;
  categoryId?: string;
  categoryName?: string;
  categoryKind?: CategoryKind;
  categoryParentId?: string;
  categoryParentName?: string;
  amountMinor: number;
}

export interface TransactionView {
  id: string;
  date: string;
  payee: string;
  note: string;
  kind: TransactionKind;
  amountMinor: number;
  postings: PostingView[];
  tags?: string[];
}

export interface MonthSummary {
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
}

export interface CategoryChild {
  id: string;
  name: string;
  amountMinor: number;
}

export interface CategoryTotal {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  amountMinor: number;
  children?: CategoryChild[];
}

export interface TagTotal {
  tag: string;
  amountMinor: number;
}

export interface FinanceSuggestions {
  tags: string[];
  notes: string[];
}

export type PresetKind = 'expense' | 'income' | 'transfer';

export interface EntryPreset {
  id: string;
  source: 'template' | 'recent';
  name: string;
  kind: PresetKind;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  payee: string;
  note: string;
  tags: string[];
}

export interface PresetList {
  templates: EntryPreset[];
  recent: EntryPreset[];
}

export interface DailyTotal {
  date: string;
  incomeMinor: number;
  expenseMinor: number;
  future: boolean;
}

export interface NetWorthPoint {
  month: string;
  netWorthMinor: number;
}

export interface YearMonthTotal {
  month: string;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  future: boolean;
}

export interface YearHeatCell {
  date: string;
  incomeMinor: number;
  expenseMinor: number;
  future: boolean;
}

export interface AccountTotal {
  id: string;
  name: string;
  incomeMinor: number;
  expenseMinor: number;
}

export interface YearReport {
  year: string;
  today: string;
  months: YearMonthTotal[];
  totals: {
    incomeMinor: number;
    expenseMinor: number;
    netMinor: number;
    savingsRate: number;
  };
  heatmap: YearHeatCell[];
  expenseCategories: CategoryTotal[];
  expenseTags: TagTotal[];
  byAccount: AccountTotal[];
}

export interface TransactionFilters {
  query?: string;
  kind?: 'expense' | 'income' | 'transfer';
  accountId?: string;
  categoryId?: string;
  tag?: string;
  from?: string;
  to?: string;
  minAmount?: string;
  maxAmount?: string;
}

export interface FinanceState {
  accounts: AccountView[];
  categories: Category[];
  netWorthMinor: number;
  monthSummary: MonthSummary;
  todaySummary: MonthSummary;
  recentTransactions: TransactionView[];
  presets: PresetList;
  netWorthTrend: NetWorthPoint[];
}

export interface MonthReport {
  month: string;
  today: string;
  transactions: TransactionView[];
  summary: MonthSummary;
  expenseCategories: CategoryTotal[];
  incomeCategories: CategoryTotal[];
  expenseTags?: TagTotal[];
  incomeTags?: TagTotal[];
  daily: DailyTotal[];
  netWorthTrend: NetWorthPoint[];
}

export interface CsvPreview {
  headers: string[];
  rows: string[][];
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: string[];
  errorCount: number;
  batchId: string | null;
}
