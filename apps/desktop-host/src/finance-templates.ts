import { createHash, randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '@workbench/storage';
import {
  getAccount,
  getCategory,
  listAccounts,
  listCategories,
} from './finance-accounts';
import { listRecentTransactions } from './finance-ledger';
import { normalizeTags } from './finance-tags';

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

export interface SaveTemplateInput {
  id?: string;
  name: string;
  kind: PresetKind;
  accountId?: string;
  toAccountId?: string;
  categoryId?: string;
  payee?: string;
  note?: string;
  tags?: string[];
}

export interface PresetList {
  templates: EntryPreset[];
  recent: EntryPreset[];
}

interface TemplateRow {
  id: string;
  name: string;
  kind: string;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  payee: string;
  note: string;
  tags: string;
  sort: number;
  created_at: string;
  updated_at: string;
}

function parseTags(text: string): string[] {
  try {
    const value = JSON.parse(text);
    return Array.isArray(value)
      ? value.filter((tag): tag is string => typeof tag === 'string')
      : [];
  } catch {
    return [];
  }
}

function rowToPreset(row: TemplateRow): EntryPreset {
  return {
    id: row.id,
    source: 'template',
    name: row.name,
    kind: row.kind as PresetKind,
    accountId: row.account_id ?? undefined,
    toAccountId: row.to_account_id ?? undefined,
    categoryId: row.category_id ?? undefined,
    payee: row.payee,
    note: row.note,
    tags: parseTags(row.tags),
  };
}

export function listTemplates(db: SqliteDatabase): EntryPreset[] {
  const rows = db
    .prepare(
      'SELECT * FROM transaction_templates ORDER BY sort, created_at',
    )
    .all() as unknown as TemplateRow[];
  return rows.map(rowToPreset);
}

function assertActiveAccount(db: SqliteDatabase, id: string): void {
  const account = getAccount(db, id);
  if (!account) throw new Error('账户不存在');
  if (account.archived) throw new Error('账户已归档');
}

function assertActiveCategory(
  db: SqliteDatabase,
  id: string,
  kind: 'expense' | 'income',
): void {
  const category = getCategory(db, id);
  if (!category || category.kind === 'adjust') throw new Error('分类不存在');
  if (category.kind !== kind) throw new Error('分类与模板收支类型不一致');
  if (category.archived) throw new Error('分类已归档');
  if (category.parentId) {
    const parent = getCategory(db, category.parentId);
    if (!parent || parent.archived) throw new Error('父分类已归档');
  }
}

export function saveTemplate(
  db: SqliteDatabase,
  input: SaveTemplateInput,
): EntryPreset {
  const name = input.name.trim();
  if (!name) throw new Error('模板名称不能为空');
  if (name.length > 20) throw new Error('模板名称过长');
  if (
    input.kind !== 'expense' &&
    input.kind !== 'income' &&
    input.kind !== 'transfer'
  ) {
    throw new Error('模板类型无效');
  }
  const payee = (input.payee ?? '').trim().slice(0, 60);
  const note = (input.note ?? '').trim().slice(0, 200);
  const tags = normalizeTags(input.tags ?? []);

  const accountId = input.accountId?.trim() || undefined;
  let toAccountId = input.toAccountId?.trim() || undefined;
  let categoryId = input.categoryId?.trim() || undefined;

  if (input.kind === 'transfer') {
    if (!accountId || !toAccountId || accountId === toAccountId) {
      throw new Error('转账模板需要两个不同账户');
    }
    assertActiveAccount(db, accountId);
    assertActiveAccount(db, toAccountId);
    categoryId = undefined;
  } else {
    if (!accountId) throw new Error('请选择账户');
    if (!categoryId) throw new Error('请选择分类');
    assertActiveAccount(db, accountId);
    assertActiveCategory(db, categoryId, input.kind);
    toAccountId = undefined;
  }

  const now = new Date().toISOString();
  const tagsJson = JSON.stringify(tags);

  if (input.id) {
    const existing = db
      .prepare('SELECT id FROM transaction_templates WHERE id = ?')
      .get(input.id);
    if (!existing) throw new Error('模板不存在');
    db.prepare(
      `UPDATE transaction_templates
       SET name = ?, kind = ?, account_id = ?, to_account_id = ?,
         category_id = ?, payee = ?, note = ?, tags = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      name,
      input.kind,
      accountId ?? null,
      toAccountId ?? null,
      categoryId ?? null,
      payee,
      note,
      tagsJson,
      now,
      input.id,
    );
    return getTemplate(db, input.id)!;
  }

  const next = db
    .prepare(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS next FROM transaction_templates',
    )
    .get() as unknown as { next: number };
  const id = randomUUID();
  db.prepare(
    `INSERT INTO transaction_templates
       (id, name, kind, account_id, to_account_id, category_id,
        payee, note, tags, sort, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    name,
    input.kind,
    accountId ?? null,
    toAccountId ?? null,
    categoryId ?? null,
    payee,
    note,
    tagsJson,
    Number(next.next),
    now,
    now,
  );
  return getTemplate(db, id)!;
}

export function getTemplate(
  db: SqliteDatabase,
  id: string,
): EntryPreset | null {
  const row = db
    .prepare('SELECT * FROM transaction_templates WHERE id = ?')
    .get(id) as TemplateRow | undefined;
  return row ? rowToPreset(row) : null;
}

export function deleteTemplate(db: SqliteDatabase, id: string): void {
  db.prepare('DELETE FROM transaction_templates WHERE id = ?').run(id);
}

function recentKey(parts: unknown[]): string {
  return createHash('sha1')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 16);
}

/** 最近使用：仅取恰好两条分录的普通交易，去重后供快捷复用。 */
export function recentPresets(
  db: SqliteDatabase,
  limit = 8,
): EntryPreset[] {
  const transactions = listRecentTransactions(db, 50);
  // 一次性取活跃账户/分类，避免按交易逐条查询
  const accountById = new Map(
    listAccounts(db).map((account) => [account.id, account]),
  );
  const categoryById = new Map(
    listCategories(db, true).map((category) => [category.id, category]),
  );
  const activeAccount = (id: string): boolean => {
    const account = accountById.get(id);
    return Boolean(account && !account.archived);
  };
  const activeCategory = (id: string): boolean => {
    const category = categoryById.get(id);
    if (!category || category.kind === 'adjust' || category.archived) {
      return false;
    }
    if (category.parentId) {
      const parent = categoryById.get(category.parentId);
      if (!parent || parent.archived) return false;
    }
    return true;
  };

  const presets = new Map<string, EntryPreset>();

  for (const transaction of transactions) {
    if (presets.size >= limit) break;
    if (transaction.kind === 'adjust') continue;
    if (transaction.postings.length !== 2) continue;

    const accountPostings = transaction.postings.filter(
      (posting) => posting.accountId,
    );
    const categoryPosting = transaction.postings.find(
      (posting) => posting.categoryId,
    );
    const tags = transaction.tags ?? [];

    if (transaction.kind === 'transfer') {
      if (accountPostings.length !== 2) continue;
      const from = accountPostings.find((posting) => posting.amountMinor < 0);
      const to = accountPostings.find((posting) => posting.amountMinor > 0);
      if (!from?.accountId || !to?.accountId) continue;
      if (!activeAccount(from.accountId) || !activeAccount(to.accountId)) {
        continue;
      }
      const key = recentKey([
        'transfer',
        from.accountId,
        to.accountId,
        transaction.payee,
        transaction.note,
        [...tags].sort(),
      ]);
      if (presets.has(key)) continue;
      presets.set(key, {
        id: `recent-${key}`,
        source: 'recent',
        name: `转账 ${from.accountName ?? ''} → ${to.accountName ?? ''}`,
        kind: 'transfer',
        accountId: from.accountId,
        toAccountId: to.accountId,
        payee: transaction.payee,
        note: transaction.note,
        tags,
      });
      continue;
    }

    if (accountPostings.length !== 1 || !accountPostings[0].accountId) continue;
    if (!categoryPosting?.categoryId) continue;
    const accountId = accountPostings[0].accountId;
    if (
      !activeAccount(accountId) ||
      !activeCategory(categoryPosting.categoryId)
    ) {
      continue;
    }
    const kind: PresetKind =
      transaction.kind === 'income' ? 'income' : 'expense';
    const key = recentKey([
      kind,
      accountId,
      categoryPosting.categoryId,
      transaction.payee,
      transaction.note,
      [...tags].sort(),
    ]);
    if (presets.has(key)) continue;
    presets.set(key, {
      id: `recent-${key}`,
      source: 'recent',
      name:
        categoryPosting.categoryName ??
        transaction.payee ??
        (kind === 'income' ? '收入' : '支出'),
      kind,
      accountId,
      categoryId: categoryPosting.categoryId,
      payee: transaction.payee,
      note: transaction.note,
      tags,
    });
  }

  return [...presets.values()];
}

export function listPresets(db: SqliteDatabase): PresetList {
  return {
    templates: listTemplates(db),
    recent: recentPresets(db),
  };
}
