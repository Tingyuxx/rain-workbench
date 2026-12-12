import type { SqliteDatabase } from '@workbench/storage';
import type { TransactionView } from './finance-format';
import { parseMoneyToCents } from './finance-format';
import { loadViews, type TransactionRow } from './finance-ledger';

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

const CANDIDATE_LIMIT = 2000;
const RESULT_LIMIT = 200;

/** 在最近 2000 条候选里做条件筛选，返回最多 200 条。 */
export function searchTransactions(
  db: SqliteDatabase,
  filters: TransactionFilters,
): TransactionView[] {
  const clauses = ['deleted_at IS NULL'];
  const params: string[] = [];
  if (filters.from) {
    clauses.push('date >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    clauses.push('date <= ?');
    params.push(filters.to);
  }
  const rows = db
    .prepare(
      `SELECT * FROM transactions WHERE ${clauses.join(' AND ')}
       ORDER BY date DESC, created_at DESC LIMIT ?`,
    )
    .all(...params, CANDIDATE_LIMIT) as unknown as TransactionRow[];

  const needle = filters.query?.trim().toLowerCase() ?? '';
  const tagNeedle = filters.tag?.trim().toLowerCase() ?? '';
  const min =
    filters.minAmount !== undefined && filters.minAmount !== ''
      ? parseMoneyToCents(filters.minAmount)
      : null;
  const max =
    filters.maxAmount !== undefined && filters.maxAmount !== ''
      ? parseMoneyToCents(filters.maxAmount)
      : null;

  return loadViews(db, rows)
    .filter((transaction) => {
      if (filters.kind && transaction.kind !== filters.kind) return false;
      if (min !== null && transaction.amountMinor < min) return false;
      if (max !== null && transaction.amountMinor > max) return false;
      if (
        filters.accountId &&
        !transaction.postings.some(
          (posting) => posting.accountId === filters.accountId,
        )
      ) {
        return false;
      }
      if (
        filters.categoryId &&
        !transaction.postings.some(
          (posting) =>
            posting.categoryId === filters.categoryId ||
            posting.categoryParentId === filters.categoryId,
        )
      ) {
        return false;
      }
      if (
        tagNeedle &&
        !(transaction.tags ?? []).some(
          (tag) => tag.toLowerCase() === tagNeedle,
        )
      ) {
        return false;
      }
      if (needle) {
        const hay = [
          transaction.payee,
          transaction.note,
          ...transaction.postings.map((posting) => posting.categoryName ?? ''),
          ...(transaction.tags ?? []),
        ]
          .join('\n')
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .slice(0, RESULT_LIMIT);
}
