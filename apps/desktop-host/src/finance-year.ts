import type { SqliteDatabase } from '@workbench/storage';
import type { TransactionView } from './finance-format';
import { loadViews, type TransactionRow } from './finance-ledger';
import {
  categoryTotals,
  tagTotals,
  type CategoryTotal,
  type TagTotal,
} from './finance-report';

export function listYearTransactions(
  db: SqliteDatabase,
  year: string,
): TransactionView[] {
  const start = `${year}-01-01`;
  const end = `${String(Number(year) + 1)}-01-01`;
  const rows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE deleted_at IS NULL AND date >= ? AND date < ?
       ORDER BY date DESC, created_at DESC`,
    )
    .all(start, end) as unknown as TransactionRow[];
  return loadViews(db, rows);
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

const pad = (value: number): string => String(value).padStart(2, '0');

export function savingsRate(incomeMinor: number, expenseMinor: number): number {
  if (incomeMinor <= 0) return 0;
  return Math.round(((incomeMinor - expenseMinor) / incomeMinor) * 10000) / 10000;
}

export function yearMonthlyTotals(
  transactions: TransactionView[],
  year: string,
  todayKey: string,
): YearMonthTotal[] {
  const currentMonth = todayKey.slice(0, 7);
  const months: YearMonthTotal[] = Array.from({ length: 12 }, (_, index) => {
    const month = `${year}-${pad(index + 1)}`;
    return {
      month,
      incomeMinor: 0,
      expenseMinor: 0,
      netMinor: 0,
      future: month > currentMonth,
    };
  });
  const index = new Map(months.map((item) => [item.month, item]));
  for (const transaction of transactions) {
    const month = index.get(transaction.date.slice(0, 7));
    if (!month) continue;
    for (const posting of transaction.postings) {
      if (posting.categoryKind === 'income') {
        month.incomeMinor += -posting.amountMinor;
      } else if (posting.categoryKind === 'expense') {
        month.expenseMinor += posting.amountMinor;
      }
    }
  }
  for (const month of months) {
    month.netMinor = month.incomeMinor - month.expenseMinor;
  }
  return months;
}

export function heatmapTotals(
  transactions: TransactionView[],
  year: string,
  todayKey: string,
): YearHeatCell[] {
  const cells: YearHeatCell[] = [];
  const cursor = new Date(Number(year), 0, 1);
  const end = new Date(Number(year) + 1, 0, 1);
  while (cursor < end) {
    const date = `${year}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`;
    cells.push({
      date,
      incomeMinor: 0,
      expenseMinor: 0,
      future: date > todayKey,
    });
    cursor.setDate(cursor.getDate() + 1);
  }
  const index = new Map(cells.map((cell) => [cell.date, cell]));
  for (const transaction of transactions) {
    const cell = index.get(transaction.date);
    if (!cell) continue;
    for (const posting of transaction.postings) {
      if (posting.categoryKind === 'income') {
        cell.incomeMinor += -posting.amountMinor;
      } else if (posting.categoryKind === 'expense') {
        cell.expenseMinor += posting.amountMinor;
      }
    }
  }
  return cells;
}

/** 只统计收支分类分录；转账与余额调整不计入。 */
export function accountTotals(
  transactions: TransactionView[],
): AccountTotal[] {
  const totals = new Map<string, AccountTotal>();
  for (const transaction of transactions) {
    if (transaction.kind !== 'income' && transaction.kind !== 'expense') {
      continue;
    }
    for (const posting of transaction.postings) {
      if (!posting.accountId) continue;
      const item =
        totals.get(posting.accountId) ??
        ({
          id: posting.accountId,
          name: posting.accountName ?? '账户',
          incomeMinor: 0,
          expenseMinor: 0,
        } satisfies AccountTotal);
      if (transaction.kind === 'income') {
        item.incomeMinor += posting.amountMinor;
      } else {
        item.expenseMinor += -posting.amountMinor;
      }
      totals.set(posting.accountId, item);
    }
  }
  return [...totals.values()].sort(
    (a, b) => b.expenseMinor - a.expenseMinor || b.incomeMinor - a.incomeMinor,
  );
}

export function buildYearReport(
  year: string,
  transactions: TransactionView[],
  todayKey: string,
): YearReport {
  const months = yearMonthlyTotals(transactions, year, todayKey);
  const incomeMinor = months.reduce((sum, item) => sum + item.incomeMinor, 0);
  const expenseMinor = months.reduce((sum, item) => sum + item.expenseMinor, 0);
  return {
    year,
    today: todayKey,
    months,
    totals: {
      incomeMinor,
      expenseMinor,
      netMinor: incomeMinor - expenseMinor,
      savingsRate: savingsRate(incomeMinor, expenseMinor),
    },
    heatmap: heatmapTotals(transactions, year, todayKey),
    expenseCategories: categoryTotals(transactions, 'expense'),
    expenseTags: tagTotals(transactions, 'expense'),
    byAccount: accountTotals(transactions),
  };
}
