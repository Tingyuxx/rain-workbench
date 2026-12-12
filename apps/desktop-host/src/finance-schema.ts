import type { SqliteDatabase } from '@workbench/storage';

interface SeedCategory {
  id: string;
  name: string;
  kind: 'income' | 'expense' | 'adjust';
  icon: string;
  sort: number;
  hidden?: number;
}

export const ADJUST_CATEGORY_ID = 'cat-adjust';

const SEED_CATEGORIES: SeedCategory[] = [
  { id: 'cat-food', name: '餐饮', kind: 'expense', icon: 'utensils', sort: 0 },
  { id: 'cat-transport', name: '交通', kind: 'expense', icon: 'car', sort: 1 },
  { id: 'cat-shopping', name: '购物', kind: 'expense', icon: 'bag', sort: 2 },
  { id: 'cat-housing', name: '居住', kind: 'expense', icon: 'home', sort: 3 },
  { id: 'cat-fun', name: '娱乐', kind: 'expense', icon: 'gamepad', sort: 4 },
  { id: 'cat-health', name: '医疗', kind: 'expense', icon: 'heart', sort: 5 },
  {
    id: 'cat-education',
    name: '教育',
    kind: 'expense',
    icon: 'book',
    sort: 6,
  },
  { id: 'cat-social', name: '人情', kind: 'expense', icon: 'gift', sort: 7 },
  { id: 'cat-other-expense', name: '其他', kind: 'expense', icon: 'more', sort: 8 },
  { id: 'cat-salary', name: '工资', kind: 'income', icon: 'wallet', sort: 0 },
  { id: 'cat-bonus', name: '奖金', kind: 'income', icon: 'sparkles', sort: 1 },
  {
    id: 'cat-invest-income',
    name: '投资收益',
    kind: 'income',
    icon: 'trending',
    sort: 2,
  },
  { id: 'cat-red-packet', name: '红包', kind: 'income', icon: 'gift', sort: 3 },
  { id: 'cat-other-income', name: '其他', kind: 'income', icon: 'more', sort: 4 },
  {
    id: ADJUST_CATEGORY_ID,
    name: '余额调整',
    kind: 'adjust',
    icon: 'scale',
    sort: 999,
    hidden: 1,
  },
];

export const financeMigrations = [
  (db: SqliteDatabase): void => {
    db.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'CNY',
        opening_balance_minor INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        sort INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE TABLE categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'circle',
        hidden INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        sort INTEGER NOT NULL DEFAULT 0
      ) STRICT;

      CREATE TABLE transactions (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        payee TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        import_batch_id TEXT,
        dedupe_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      ) STRICT;

      CREATE TABLE postings (
        id TEXT PRIMARY KEY,
        transaction_id TEXT NOT NULL REFERENCES transactions(id),
        account_id TEXT REFERENCES accounts(id),
        category_id TEXT REFERENCES categories(id),
        amount_minor INTEGER NOT NULL,
        sort INTEGER NOT NULL DEFAULT 0,
        CHECK ((account_id IS NULL) <> (category_id IS NULL))
      ) STRICT;

      CREATE TABLE import_batches (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        imported_count INTEGER NOT NULL,
        skipped_count INTEGER NOT NULL
      ) STRICT;

      CREATE INDEX idx_postings_txn ON postings(transaction_id);
      CREATE INDEX idx_postings_account ON postings(account_id);
      CREATE INDEX idx_postings_category ON postings(category_id);
      CREATE INDEX idx_txn_date ON transactions(date);
      CREATE INDEX idx_txn_hash ON transactions(dedupe_hash);
    `);

    const insert = db.prepare(
      `INSERT INTO categories (id, name, kind, icon, hidden, archived, sort)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    );
    for (const category of SEED_CATEGORIES) {
      insert.run(
        category.id,
        category.name,
        category.kind,
        category.icon,
        category.hidden ?? 0,
        category.sort,
      );
    }
  },
  // v2：分类两级（parent_id）+ 交易标签（transaction_tags）
  (db: SqliteDatabase): void => {
    db.exec(`
      ALTER TABLE categories ADD COLUMN parent_id TEXT REFERENCES categories(id);

      CREATE TABLE transaction_tags (
        transaction_id TEXT NOT NULL REFERENCES transactions(id),
        tag TEXT NOT NULL,
        PRIMARY KEY (transaction_id, tag)
      ) STRICT;

      CREATE INDEX idx_tags_tag ON transaction_tags(tag);
    `);
  },
  // v3：记账模板（不含金额）
  (db: SqliteDatabase): void => {
    db.exec(`
      CREATE TABLE transaction_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        account_id TEXT REFERENCES accounts(id),
        to_account_id TEXT REFERENCES accounts(id),
        category_id TEXT REFERENCES categories(id),
        payee TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '[]',
        sort INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      ) STRICT;

      CREATE INDEX idx_templates_sort ON transaction_templates(sort);
    `);
  },
];
