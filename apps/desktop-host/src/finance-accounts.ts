import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '@workbench/storage';
import {
  ADJUST_CATEGORY_ID,
} from './finance-schema';
import {
  assertAccountType,
  parseMoneyToCents,
  type Account,
  type AccountView,
  type Category,
  type CategoryKind,
} from './finance-format';

interface AccountRow {
  id: string;
  name: string;
  type: string;
  currency: string;
  opening_balance_minor: number;
  archived: number;
  sort: number;
  created_at: string;
  updated_at: string;
  balance_minor?: number;
}

interface CategoryRow {
  id: string;
  name: string;
  kind: string;
  icon: string;
  hidden: number;
  archived: number;
  sort: number;
  parent_id: string | null;
}

function rowToAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type as Account['type'],
    currency: row.currency,
    openingBalanceMinor: Number(row.opening_balance_minor),
    archived: Number(row.archived) === 1,
    sort: Number(row.sort),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as CategoryKind,
    icon: row.icon,
    hidden: Number(row.hidden) === 1,
    archived: Number(row.archived) === 1,
    sort: Number(row.sort),
    parentId: row.parent_id ?? null,
  };
}

const ACCOUNT_SELECT = `
  SELECT a.*,
    a.opening_balance_minor + COALESCE(
      SUM(CASE WHEN t.deleted_at IS NULL THEN p.amount_minor ELSE 0 END), 0
    ) AS balance_minor
  FROM accounts a
  LEFT JOIN postings p ON p.account_id = a.id
  LEFT JOIN transactions t ON t.id = p.transaction_id
`;

export function listAccounts(db: SqliteDatabase): AccountView[] {
  const rows = db
    .prepare(
      `${ACCOUNT_SELECT}
       GROUP BY a.id
       ORDER BY a.sort, a.created_at`,
    )
    .all() as unknown as AccountRow[];
  return rows.map((row) => ({
    ...rowToAccount(row),
    balanceMinor: Number(row.balance_minor ?? 0),
  }));
}

export function getAccountView(
  db: SqliteDatabase,
  id: string,
): AccountView | null {
  const row = db
    .prepare(`${ACCOUNT_SELECT} WHERE a.id = ? GROUP BY a.id`)
    .get(id) as unknown as AccountRow | undefined;
  if (!row) return null;
  return {
    ...rowToAccount(row),
    balanceMinor: Number(row.balance_minor ?? 0),
  };
}

export function getAccount(db: SqliteDatabase, id: string): Account | null {
  const row = db
    .prepare('SELECT * FROM accounts WHERE id = ?')
    .get(id) as unknown as AccountRow | undefined;
  return row ? rowToAccount(row) : null;
}

export function saveAccount(
  db: SqliteDatabase,
  input: {
    id?: string;
    name: string;
    type: string;
    openingBalance?: string | number;
    sort?: number;
  },
): AccountView {
  const name = input.name.trim();
  if (!name) throw new Error('账户名称不能为空');
  if (name.length > 40) throw new Error('账户名称过长');
  const type = assertAccountType(input.type);
  const opening =
    input.openingBalance === undefined
      ? 0
      : parseMoneyToCents(input.openingBalance);
  // 信用卡/贷款统一以负数表示欠款，不依赖调用方传符号
  const signedOpening =
    type === 'credit' || type === 'loan' ? -Math.abs(opening) : opening;
  const now = new Date().toISOString();
  const id = input.id ?? randomUUID();

  if (input.id) {
    const existing = getAccount(db, input.id);
    if (!existing) throw new Error('账户不存在');
    db.prepare(
      `UPDATE accounts SET name = ?, type = ?, opening_balance_minor = ?,
         updated_at = ? WHERE id = ?`,
    ).run(name, type, signedOpening, now, input.id);
  } else {
    const next = db
      .prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS next FROM accounts')
      .get() as unknown as { next: number };
    db.prepare(
      `INSERT INTO accounts (id, name, type, currency, opening_balance_minor,
         archived, sort, created_at, updated_at)
       VALUES (?, ?, ?, 'CNY', ?, 0, ?, ?, ?)`,
    ).run(
      id,
      name,
      type,
      signedOpening,
      input.sort ?? Number(next.next),
      now,
      now,
    );
  }

  const view = getAccountView(db, id);
  if (!view) throw new Error('账户保存失败');
  return view;
}

export function archiveAccount(
  db: SqliteDatabase,
  id: string,
  archived: boolean,
): AccountView {
  const existing = getAccount(db, id);
  if (!existing) throw new Error('账户不存在');
  db.prepare('UPDATE accounts SET archived = ?, updated_at = ? WHERE id = ?')
    .run(archived ? 1 : 0, new Date().toISOString(), id);
  const view = getAccountView(db, id);
  if (!view) throw new Error('账户不存在');
  return view;
}

export function listCategories(
  db: SqliteDatabase,
  includeHidden = false,
): Category[] {
  const rows = db
    .prepare(
      `SELECT * FROM categories ${includeHidden ? '' : 'WHERE hidden = 0'}
       ORDER BY kind, sort, name`,
    )
    .all() as unknown as CategoryRow[];
  return rows.map(rowToCategory);
}

export function getCategory(
  db: SqliteDatabase,
  id: string,
): Category | null {
  const row = db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .get(id) as unknown as CategoryRow | undefined;
  return row ? rowToCategory(row) : null;
}

function assertCategoryParent(
  db: SqliteDatabase,
  parentId: string,
  childKind: 'income' | 'expense',
  selfId?: string,
): void {
  if (selfId && parentId === selfId) {
    throw new Error('分类不能作为自己的父分类');
  }
  const parent = getCategory(db, parentId);
  if (!parent || parent.kind === 'adjust') {
    throw new Error('父分类不存在');
  }
  if (parent.kind !== childKind) {
    throw new Error('父子分类的收支类型必须一致');
  }
  if (parent.parentId) {
    throw new Error('最多支持两级分类');
  }
}

export function saveCategory(
  db: SqliteDatabase,
  input: {
    id?: string;
    name: string;
    kind: 'income' | 'expense';
    icon?: string;
    parentId?: string | null;
  },
): Category {
  const name = input.name.trim();
  if (!name) throw new Error('分类名称不能为空');
  if (name.length > 20) throw new Error('分类名称过长');
  if (input.kind !== 'income' && input.kind !== 'expense') {
    throw new Error('分类类型无效');
  }
  const icon = (input.icon ?? 'more').slice(0, 20);

  if (input.id) {
    const existing = getCategory(db, input.id);
    if (!existing || existing.kind === 'adjust') {
      throw new Error('分类不存在');
    }
    const parentId =
      input.parentId === undefined
        ? (existing.parentId ?? null)
        : input.parentId;
    if (parentId) {
      assertCategoryParent(db, parentId, existing.kind, input.id);
      const hasChild = db
        .prepare('SELECT 1 FROM categories WHERE parent_id = ? LIMIT 1')
        .get(input.id);
      if (hasChild) {
        throw new Error('已有子分类的分类不能再设为子分类');
      }
    }
    db.prepare(
      'UPDATE categories SET name = ?, icon = ?, parent_id = ? WHERE id = ?',
    ).run(name, icon, parentId, input.id);
    return getCategory(db, input.id)!;
  }

  const parentId = input.parentId ?? null;
  if (parentId) {
    assertCategoryParent(db, parentId, input.kind);
    if (getCategory(db, parentId)?.archived) {
      throw new Error('父分类已归档，不能添加子分类');
    }
  }

  const next = db
    .prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS next FROM categories')
    .get() as unknown as { next: number };
  const id = randomUUID();
  db.prepare(
    `INSERT INTO categories (id, name, kind, icon, hidden, archived, sort, parent_id)
     VALUES (?, ?, ?, ?, 0, 0, ?, ?)`,
  ).run(id, name, input.kind, icon, Number(next.next), parentId);
  return getCategory(db, id)!;
}

export function archiveCategory(
  db: SqliteDatabase,
  id: string,
  archived: boolean,
): Category {
  const existing = getCategory(db, id);
  if (!existing) throw new Error('分类不存在');
  if (id === ADJUST_CATEGORY_ID) throw new Error('系统分类不能归档');
  db.prepare('UPDATE categories SET archived = ? WHERE id = ?').run(
    archived ? 1 : 0,
    id,
  );
  return getCategory(db, id)!;
}

export function getAccountBalanceAt(
  db: SqliteDatabase,
  id: string,
  dateKey: string,
): number {
  const row = db
    .prepare(
      `SELECT a.opening_balance_minor + COALESCE(
         SUM(CASE WHEN t.deleted_at IS NULL AND t.date <= ?
           THEN p.amount_minor ELSE 0 END), 0
       ) AS balance
       FROM accounts a
       LEFT JOIN postings p ON p.account_id = a.id
       LEFT JOIN transactions t ON t.id = p.transaction_id
       WHERE a.id = ? GROUP BY a.id`,
    )
    .get(dateKey, id) as unknown as { balance: number } | undefined;
  return Number(row?.balance ?? 0);
}

export function getAccountBalance(db: SqliteDatabase, id: string): number {
  return getAccountBalanceAt(db, id, '9999-12-31');
}

/**
 * 一次查询算出多个日期的净资产，供趋势图使用，避免逐月重复全表聚合。
 */
export function netWorthSeries(
  db: SqliteDatabase,
  dateKeys: string[],
): number[] {
  if (dateKeys.length === 0) return [];
  const sorted = [...new Set(dateKeys)].sort();
  const latest = sorted[sorted.length - 1];
  const opening = Number(
    (
      db
        .prepare(
          'SELECT COALESCE(SUM(opening_balance_minor), 0) AS total FROM accounts',
        )
        .get() as { total: number }
    ).total,
  );
  const rows = db
    .prepare(
      `SELECT t.date AS date, SUM(p.amount_minor) AS amount
       FROM postings p
       JOIN transactions t ON t.id = p.transaction_id
       WHERE p.account_id IS NOT NULL
         AND t.deleted_at IS NULL AND t.date <= ?
       GROUP BY t.date ORDER BY t.date`,
    )
    .all(latest) as unknown as Array<{ date: string; amount: number }>;

  const totals = new Map<string, number>();
  let cursor = 0;
  let running = 0;
  for (const key of sorted) {
    while (cursor < rows.length && rows[cursor].date <= key) {
      running += Number(rows[cursor].amount);
      cursor += 1;
    }
    totals.set(key, opening + running);
  }
  return dateKeys.map((key) => totals.get(key) ?? opening);
}

export function netWorthAt(db: SqliteDatabase, dateKey: string): number {
  const row = db
    .prepare(
      `SELECT
         COALESCE((SELECT SUM(opening_balance_minor) FROM accounts), 0)
         + COALESCE((
           SELECT SUM(p.amount_minor)
           FROM postings p
           JOIN transactions t ON t.id = p.transaction_id
           WHERE p.account_id IS NOT NULL
             AND t.deleted_at IS NULL AND t.date <= ?
         ), 0) AS total`,
    )
    .get(dateKey) as unknown as { total: number };
  return Number(row.total ?? 0);
}
