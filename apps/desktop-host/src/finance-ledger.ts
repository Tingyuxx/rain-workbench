import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '@workbench/storage';
import {
  getAccount,
  getAccountBalanceAt,
  getCategory,
} from './finance-accounts';
import { ADJUST_CATEGORY_ID } from './finance-schema';
import {
  isValidDateKey,
  localTodayKey,
  monthRange,
  parseMoneyToCents,
  transactionDedupeHash,
  type PostingInput,
  type PostingView,
  type TransactionKind,
  type TransactionView,
} from './finance-format';

interface TransactionRow {
  id: string;
  date: string;
  payee: string;
  note: string;
  import_batch_id: string | null;
  dedupe_hash: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface PostingRow {
  id: string;
  transaction_id: string;
  account_id: string | null;
  category_id: string | null;
  amount_minor: number;
  sort: number;
  account_name: string | null;
  category_name: string | null;
  category_kind: string | null;
  category_parent_id: string | null;
  category_parent_name: string | null;
}

export interface SaveTransactionInput {
  id?: string;
  date: string;
  payee?: string;
  note?: string;
  postings: PostingInput[];
  /** undefined = 编辑时保留原标签；[] = 清空。 */
  tags?: string[];
}

export interface FinanceSuggestions {
  tags: string[];
  notes: string[];
}

function normalizeTags(tags: string[]): string[] {
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().slice(0, 20);
    if (!tag || result.includes(tag)) continue;
    result.push(tag);
    if (result.length >= 10) break;
  }
  return result;
}

function runInTransaction<T>(db: SqliteDatabase, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 保留原始错误
    }
    throw error;
  }
}

function toView(
  row: TransactionRow,
  postings: PostingView[],
  tags: string[],
): TransactionView {
  const kinds = postings
    .map((posting) => posting.categoryKind)
    .filter((kind): kind is 'income' | 'expense' | 'adjust' => Boolean(kind));
  let kind: TransactionKind = 'transfer';
  if (kinds.includes('adjust')) kind = 'adjust';
  else if (kinds.includes('income')) kind = 'income';
  else if (kinds.includes('expense')) kind = 'expense';
  const amountMinor = postings.reduce(
    (max, posting) => Math.max(max, Math.abs(posting.amountMinor)),
    0,
  );
  return {
    id: row.id,
    date: row.date,
    payee: row.payee,
    note: row.note,
    kind,
    amountMinor,
    postings,
    tags,
  };
}

function loadViews(
  db: SqliteDatabase,
  rows: TransactionRow[],
): TransactionView[] {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const postings = db
    .prepare(
      `SELECT p.*, a.name AS account_name, c.name AS category_name,
         c.kind AS category_kind, c.parent_id AS category_parent_id,
         parent.name AS category_parent_name
       FROM postings p
       LEFT JOIN accounts a ON a.id = p.account_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN categories parent ON parent.id = c.parent_id
       WHERE p.transaction_id IN (${placeholders})
       ORDER BY p.sort`,
    )
    .all(...ids) as unknown as PostingRow[];

  const byTransaction = new Map<string, PostingView[]>();
  for (const row of postings) {
    const view: PostingView = {
      accountId: row.account_id ?? undefined,
      accountName: row.account_name ?? undefined,
      categoryId: row.category_id ?? undefined,
      categoryName: row.category_name ?? undefined,
      categoryKind: (row.category_kind ?? undefined) as
        | 'income'
        | 'expense'
        | 'adjust'
        | undefined,
      categoryParentId: row.category_parent_id ?? undefined,
      categoryParentName: row.category_parent_name ?? undefined,
      amountMinor: Number(row.amount_minor),
    };
    const list = byTransaction.get(row.transaction_id);
    if (list) list.push(view);
    else byTransaction.set(row.transaction_id, [view]);
  }

  // 标签单独批量查询，避免 JOIN 到 postings 造成按标签扇出
  const tagRows = db
    .prepare(
      `SELECT transaction_id, tag FROM transaction_tags
       WHERE transaction_id IN (${placeholders})
       ORDER BY tag`,
    )
    .all(...ids) as unknown as Array<{ transaction_id: string; tag: string }>;
  const tagsByTransaction = new Map<string, string[]>();
  for (const row of tagRows) {
    const list = tagsByTransaction.get(row.transaction_id);
    if (list) list.push(row.tag);
    else tagsByTransaction.set(row.transaction_id, [row.tag]);
  }

  return rows.map((row) =>
    toView(
      row,
      byTransaction.get(row.id) ?? [],
      tagsByTransaction.get(row.id) ?? [],
    ),
  );
}

export function listMonthTransactions(
  db: SqliteDatabase,
  month: string,
): TransactionView[] {
  const { start, end } = monthRange(month);
  const rows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE deleted_at IS NULL AND date >= ? AND date < ?
       ORDER BY date DESC, created_at DESC`,
    )
    .all(start, end) as unknown as TransactionRow[];
  return loadViews(db, rows);
}

export function listRecentTransactions(
  db: SqliteDatabase,
  limit = 5,
): TransactionView[] {
  const rows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE deleted_at IS NULL
       ORDER BY date DESC, created_at DESC
       LIMIT ?`,
    )
    .all(Math.min(Math.max(limit, 1), 50)) as unknown as TransactionRow[];
  return loadViews(db, rows);
}

export function getTransactionView(
  db: SqliteDatabase,
  id: string,
): TransactionView | null {
  const row = db
    .prepare(
      'SELECT * FROM transactions WHERE id = ? AND deleted_at IS NULL',
    )
    .get(id) as unknown as TransactionRow | undefined;
  if (!row) return null;
  return loadViews(db, [row])[0] ?? null;
}

export function saveTransaction(
  db: SqliteDatabase,
  input: SaveTransactionInput,
): TransactionView {
  if (!isValidDateKey(input.date)) throw new Error('日期无效');
  if (input.date > localTodayKey()) throw new Error('不能记录未来日期');
  const payee = (input.payee ?? '').trim().slice(0, 60);
  const note = (input.note ?? '').trim().slice(0, 200);
  // undefined = 编辑时保留原标签；数组 = 替换
  const tags =
    input.tags === undefined ? undefined : normalizeTags(input.tags);
  if (!Array.isArray(input.postings) || input.postings.length < 2) {
    throw new Error('至少需要两条分录');
  }

  const parsed = input.postings.map((posting) => {
    const accountId = posting.accountId?.trim() || undefined;
    const categoryId = posting.categoryId?.trim() || undefined;
    if (Boolean(accountId) === Boolean(categoryId)) {
      throw new Error('每条分录必须且只能指向账户或分类');
    }
    const amountMinor = parseMoneyToCents(posting.amount);
    if (amountMinor === 0) throw new Error('分录金额不能为 0');
    return { accountId, categoryId, amountMinor };
  });

  const sum = parsed.reduce((total, posting) => total + posting.amountMinor, 0);
  if (sum !== 0) throw new Error('交易借贷不平衡');

  let categoryKind: 'income' | 'expense' | null = null;
  for (const posting of parsed) {
    if (posting.accountId) {
      const account = getAccount(db, posting.accountId);
      if (!account) throw new Error('账户不存在');
      if (account.archived) throw new Error('账户已归档');
    } else if (posting.categoryId) {
      const category = getCategory(db, posting.categoryId);
      if (!category || category.kind === 'adjust') {
        throw new Error('分类不存在');
      }
      if (category.archived) throw new Error('分类已归档');
      if (category.parentId) {
        const parent = getCategory(db, category.parentId);
        if (!parent) throw new Error('父分类不存在');
        if (parent.archived) throw new Error('父分类已归档');
      }
      if (categoryKind && categoryKind !== category.kind) {
        throw new Error('同一笔交易不能混用收入与支出分类');
      }
      categoryKind = category.kind;
    }
  }

  if (!parsed.some((posting) => posting.accountId)) {
    throw new Error('交易至少需要一个账户分录');
  }
  const accountSum = parsed
    .filter((posting) => posting.accountId)
    .reduce((total, posting) => total + posting.amountMinor, 0);
  const categorySum = parsed
    .filter((posting) => posting.categoryId)
    .reduce((total, posting) => total + posting.amountMinor, 0);
  if (categoryKind === 'expense' && !(accountSum < 0 && categorySum > 0)) {
    throw new Error('支出分录方向不正确');
  }
  if (categoryKind === 'income' && !(accountSum > 0 && categorySum < 0)) {
    throw new Error('收入分录方向不正确');
  }

  let dedupeHash: string | null = null;
  if (categoryKind && parsed.length === 2) {
    const accountPosting = parsed.find((posting) => posting.accountId);
    const categoryPosting = parsed.find((posting) => posting.categoryId);
    if (accountPosting?.accountId && categoryPosting) {
      dedupeHash = transactionDedupeHash({
        accountId: accountPosting.accountId,
        date: input.date,
        direction: categoryKind,
        amountMinor: categoryPosting.amountMinor,
        payee,
        note,
      });
    }
  }

  const now = new Date().toISOString();
  const id = input.id ?? randomUUID();

  runInTransaction(db, () => {
    if (input.id) {
      const existing = db
        .prepare(
          'SELECT id FROM transactions WHERE id = ? AND deleted_at IS NULL',
        )
        .get(input.id);
      if (!existing) throw new Error('交易不存在');
      db.prepare(
        `UPDATE transactions SET date = ?, payee = ?, note = ?,
           dedupe_hash = ?, import_batch_id = NULL, updated_at = ?
         WHERE id = ?`,
      ).run(input.date, payee, note, dedupeHash, now, id);
      db.prepare('DELETE FROM postings WHERE transaction_id = ?').run(id);
    } else {
      db.prepare(
        `INSERT INTO transactions (id, date, payee, note, import_batch_id,
           dedupe_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).run(id, input.date, payee, note, dedupeHash, now, now);
    }

    const insert = db.prepare(
      `INSERT INTO postings (id, transaction_id, account_id, category_id,
         amount_minor, sort) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    parsed.forEach((posting, index) => {
      insert.run(
        randomUUID(),
        id,
        posting.accountId ?? null,
        posting.categoryId ?? null,
        posting.amountMinor,
        index,
      );
    });

    if (tags !== undefined) {
      db.prepare('DELETE FROM transaction_tags WHERE transaction_id = ?').run(
        id,
      );
      const insertTag = db.prepare(
        'INSERT OR IGNORE INTO transaction_tags (transaction_id, tag) VALUES (?, ?)',
      );
      for (const tag of tags) insertTag.run(id, tag);
    }
  });

  const view = getTransactionView(db, id);
  if (!view) throw new Error('交易保存失败');
  return view;
}

/** 最近 200 条未删除交易里的去重标签与高频备注，供记账建议。 */
export function listSuggestions(db: SqliteDatabase): FinanceSuggestions {
  const rows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE deleted_at IS NULL
       ORDER BY date DESC, created_at DESC
       LIMIT 200`,
    )
    .all() as unknown as TransactionRow[];
  if (rows.length === 0) return { tags: [], notes: [] };

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const tagRows = db
    .prepare(
      `SELECT DISTINCT tag FROM transaction_tags
       WHERE transaction_id IN (${placeholders})
       ORDER BY tag`,
    )
    .all(...ids) as unknown as Array<{ tag: string }>;

  const noteCounts = new Map<string, number>();
  for (const row of rows) {
    const note = row.note.trim();
    if (!note) continue;
    noteCounts.set(note, (noteCounts.get(note) ?? 0) + 1);
  }
  const notes = [...noteCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([note]) => note);

  return { tags: tagRows.map((row) => row.tag), notes };
}

export function deleteTransaction(db: SqliteDatabase, id: string): boolean {
  const result = db
    .prepare(
      'UPDATE transactions SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL',
    )
    .run(new Date().toISOString(), id) as { changes?: number | bigint };
  return Number(result.changes ?? 0) > 0;
}

export function adjustBalance(
  db: SqliteDatabase,
  input: {
    accountId: string;
    targetBalance: string | number;
    date: string;
    note?: string;
  },
): { id: string | null; deltaMinor: number } {
  if (!isValidDateKey(input.date)) throw new Error('日期无效');
  if (input.date > localTodayKey()) throw new Error('不能记录未来日期');
  const account = getAccount(db, input.accountId);
  if (!account) throw new Error('账户不存在');
  const target = parseMoneyToCents(input.targetBalance);
  const current = getAccountBalanceAt(db, input.accountId, input.date);
  const delta = target - current;
  if (delta === 0) return { id: null, deltaMinor: 0 };
  if (!getCategory(db, ADJUST_CATEGORY_ID)) throw new Error('余额调整分类缺失');

  const id = randomUUID();
  const now = new Date().toISOString();
  const note = (input.note ?? '').trim().slice(0, 200);
  runInTransaction(db, () => {
    db.prepare(
      `INSERT INTO transactions (id, date, payee, note, import_batch_id,
         dedupe_hash, created_at, updated_at)
       VALUES (?, ?, '余额调整', ?, NULL, NULL, ?, ?)`,
    ).run(id, input.date, note, now, now);
    const insert = db.prepare(
      `INSERT INTO postings (id, transaction_id, account_id, category_id,
         amount_minor, sort) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insert.run(randomUUID(), id, input.accountId, null, delta, 0);
    insert.run(randomUUID(), id, null, ADJUST_CATEGORY_ID, -delta, 1);
  });
  return { id, deltaMinor: delta };
}

