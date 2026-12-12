import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FinanceStore } from '../../apps/desktop-host/src/finance-store';
import {
  currentMonthKey,
  localTodayKey,
} from '../../apps/desktop-host/src/finance-format';

let dir: string;
let store: FinanceStore;

function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function createAccount(
  name: string,
  type: 'cash' | 'bank' | 'credit' | 'loan' | 'investment',
  opening: string,
) {
  return store.saveAccount({ name, type, openingBalance: opening });
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-finance-'));
  store = new FinanceStore(dir);
  store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('finance store', () => {
  it('seeds default categories and hides the adjust category', () => {
    const visible = store.listCategories(false);
    expect(visible.some((item) => item.id === 'cat-food')).toBe(true);
    expect(visible.some((item) => item.id === 'cat-salary')).toBe(true);
    expect(visible.some((item) => item.id === 'cat-adjust')).toBe(false);
    const all = store.listCategories(true);
    expect(all.some((item) => item.id === 'cat-adjust')).toBe(true);
  });

  it('derives balances and net worth from postings', () => {
    const cash = createAccount('现金', 'cash', '1000.00');
    const bank = createAccount('工资卡', 'bank', '0.00');
    const today = localTodayKey();

    store.saveTransaction({
      date: today,
      payee: '午餐',
      postings: [
        { accountId: cash.id, amount: '-50.00' },
        { categoryId: 'cat-food', amount: '50.00' },
      ],
    });
    store.saveTransaction({
      date: today,
      payee: '工资',
      postings: [
        { accountId: bank.id, amount: '2000.00' },
        { categoryId: 'cat-salary', amount: '-2000.00' },
      ],
    });
    store.saveTransaction({
      date: today,
      payee: '转账',
      postings: [
        { accountId: bank.id, amount: '-100.00' },
        { accountId: cash.id, amount: '100.00' },
      ],
    });

    const balances = new Map(
      store.listAccounts().map((item) => [item.id, item.balanceMinor]),
    );
    expect(balances.get(cash.id)).toBe(105000);
    expect(balances.get(bank.id)).toBe(190000);
    expect(store.netWorthNow()).toBe(295000);

    const keys = ['2026-01-31', today, '2099-12-31'];
    expect(store.netWorthSeries(keys)).toEqual(
      keys.map((key) => store.netWorthAt(key)),
    );
  });

  it('rejects unbalanced, future and invalid transactions', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const today = localTodayKey();

    expect(() =>
      store.saveTransaction({
        date: today,
        postings: [
          { accountId: cash.id, amount: '-50.00' },
          { categoryId: 'cat-food', amount: '40.00' },
        ],
      }),
    ).toThrow('不平衡');

    expect(() =>
      store.saveTransaction({
        date: tomorrow(),
        postings: [
          { accountId: cash.id, amount: '-50.00' },
          { categoryId: 'cat-food', amount: '50.00' },
        ],
      }),
    ).toThrow('未来');

    expect(() =>
      store.saveTransaction({
        date: today,
        postings: [
          { accountId: cash.id, amount: '-50.00' },
          { categoryId: 'cat-food', amount: '30.00' },
          { categoryId: 'cat-salary', amount: '20.00' },
        ],
      }),
    ).toThrow('混用');

    expect(() =>
      store.saveTransaction({
        date: today,
        postings: [
          { accountId: cash.id, amount: '50.00' },
          { categoryId: 'cat-food', amount: '-50.00' },
        ],
      }),
    ).toThrow('方向');

    expect(() =>
      store.saveTransaction({
        date: today,
        postings: [
          { categoryId: 'cat-food', amount: '50.00' },
          { categoryId: 'cat-other-expense', amount: '-50.00' },
        ],
      }),
    ).toThrow('账户分录');
  });

  it('edits and soft deletes transactions', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const today = localTodayKey();
    const created = store.saveTransaction({
      date: today,
      payee: '午餐',
      postings: [
        { accountId: cash.id, amount: '-50.00' },
        { categoryId: 'cat-food', amount: '50.00' },
      ],
    });
    expect(store.getAccountBalance(cash.id)).toBe(5000);

    store.saveTransaction({
      id: created.id,
      date: today,
      payee: '午餐',
      postings: [
        { accountId: cash.id, amount: '-80.00' },
        { categoryId: 'cat-food', amount: '80.00' },
      ],
    });
    expect(store.getAccountBalance(cash.id)).toBe(2000);

    expect(store.deleteTransaction(created.id)).toBe(true);
    expect(store.getAccountBalance(cash.id)).toBe(10000);
  });

  it('creates a balance adjustment that is not income or expense', () => {
    const invest = createAccount('基金', 'investment', '1000.00');
    const today = localTodayKey();

    const result = store.adjustBalance({
      accountId: invest.id,
      targetBalance: '1200.00',
      date: today,
      note: '月底市值',
    });
    expect(result.deltaMinor).toBe(20000);
    expect(store.getAccountBalance(invest.id)).toBe(120000);

    const adjustView = store.listRecentTransactions(1)[0];
    expect(adjustView.kind).toBe('adjust');

    expect(
      store.adjustBalance({
        accountId: invest.id,
        targetBalance: '1200.00',
        date: today,
      }).id,
    ).toBeNull();
  });

  it('normalizes liability opening balances and rejects archived accounts', () => {
    const card = createAccount('信用卡', 'credit', '500.00');
    expect(card.openingBalanceMinor).toBe(-50000);
    expect(store.netWorthNow()).toBe(-50000);

    const cash = createAccount('现金', 'cash', '100.00');
    store.archiveAccount(cash.id, true);
    expect(() =>
      store.saveTransaction({
        date: localTodayKey(),
        postings: [
          { accountId: cash.id, amount: '-10.00' },
          { categoryId: 'cat-food', amount: '10.00' },
        ],
      }),
    ).toThrow('归档');
  });

  it('keeps edited imported rows when undoing the batch', () => {
    const cash = createAccount('现金', 'cash', '0.00');
    const today = localTodayKey();
    const batchId = store.createImportBatch();
    store.insertImportedRows(batchId, [
      {
        date: today,
        payee: '早餐',
        note: '',
        direction: 'expense',
        amountMinor: 2050,
        categoryId: 'cat-food',
        accountId: cash.id,
        dedupeHash: 'hash-edit',
      },
    ]);
    store.finishImportBatch(batchId, 1, 0);
    const imported = store.listMonthTransactions(currentMonthKey(today))[0];
    expect(imported).toBeTruthy();

    store.saveTransaction({
      id: imported.id,
      date: today,
      payee: '手动修改',
      postings: [
        { accountId: cash.id, amount: '-20.00' },
        { categoryId: 'cat-food', amount: '20.00' },
      ],
    });
    expect(store.undoImport(batchId)).toEqual({ removed: 0, remaining: 1 });
    expect(store.getTransaction(imported.id)).not.toBeNull();
  });

  it('imports rows, detects duplicates and undoes a batch', () => {
    const cash = createAccount('现金', 'cash', '0.00');
    const today = localTodayKey();
    const row = {
      date: today,
      payee: '早餐',
      note: '',
      direction: 'expense' as const,
      amountMinor: 2050,
      categoryId: 'cat-food',
      accountId: cash.id,
      dedupeHash: 'hash-1',
    };

    const batchId = store.createImportBatch();
    expect(store.insertImportedRows(batchId, [row])).toBe(1);
    store.finishImportBatch(batchId, 1, 0);
    expect(store.getAccountBalance(cash.id)).toBe(-2050);
    expect(store.findExistingHashes(['hash-1']).has('hash-1')).toBe(true);

    expect(store.undoImport(batchId)).toEqual({ removed: 1, remaining: 0 });
    expect(store.getAccountBalance(cash.id)).toBe(0);
  });

  it('importBatch 在一个事务内创建、写入并收尾批次', () => {
    const cash = createAccount('批量导入', 'cash', '0.00');
    const row = {
      date: localTodayKey(),
      payee: '早餐',
      note: '',
      direction: 'expense' as const,
      amountMinor: 2050,
      categoryId: 'cat-food',
      accountId: cash.id,
      dedupeHash: 'hash-bulk',
    };

    const result = store.importBatch([row], 2);
    expect(result.imported).toBe(1);
    expect(store.getAccountBalance(cash.id)).toBe(-2050);
  });

  it('补记调整余额按指定日期计算差额', () => {
    const bank = createAccount('历史账户', 'bank', '0.00');
    const today = localTodayKey();
    const yesterday = (() => {
      const date = new Date();
      date.setDate(date.getDate() - 1);
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      return `${date.getFullYear()}-${month}-${day}`;
    })();

    store.saveTransaction({
      date: today,
      payee: '工资',
      postings: [
        { accountId: bank.id, amount: '100.00' },
        { categoryId: 'cat-salary', amount: '-100.00' },
      ],
    });
    expect(store.getAccountBalance(bank.id)).toBe(10000);

    store.adjustBalance({
      accountId: bank.id,
      targetBalance: '50.00',
      date: yesterday,
    });
    expect(store.getAccountBalance(bank.id)).toBe(15000);
  });

  it('supports two-level categories with validation', () => {
    const parent = store.saveCategory({ name: '餐饮', kind: 'expense' });
    const child = store.saveCategory({
      name: '早餐',
      kind: 'expense',
      parentId: parent.id,
    });
    expect(child.parentId).toBe(parent.id);
    expect(parent.parentId ?? null).toBeNull();

    // 跨收支类型不能挂
    expect(() =>
      store.saveCategory({
        name: '午餐',
        kind: 'income',
        parentId: parent.id,
      }),
    ).toThrow();

    // 已有父的子分类不能再作为父（禁三级）
    const second = store.saveCategory({
      name: '午餐',
      kind: 'expense',
      parentId: parent.id,
    });
    expect(() =>
      store.saveCategory({
        name: '三级',
        kind: 'expense',
        parentId: second.id,
      }),
    ).toThrow();
  });

  it('stores and replaces transaction tags', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const today = localTodayKey();
    const postings = [
      { accountId: cash.id, amount: '-10.00' },
      { categoryId: 'cat-food', amount: '10.00' },
    ];

    const tx = store.saveTransaction({
      date: today,
      tags: ['旅行', ' 旅行 ', '公司报销'],
      postings,
    });
    expect([...(tx.tags ?? [])].sort()).toEqual(['公司报销', '旅行']);

    const edited = store.saveTransaction({
      id: tx.id,
      date: today,
      tags: [],
      postings,
    });
    expect(edited.tags ?? []).toEqual([]);
  });

  it('suggests recent tags and notes', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const today = localTodayKey();
    const postings = [
      { accountId: cash.id, amount: '-10.00' },
      { categoryId: 'cat-food', amount: '10.00' },
    ];

    store.saveTransaction({ date: today, note: '午餐', tags: ['工作'], postings });
    store.saveTransaction({
      date: today,
      note: '晚餐',
      tags: ['工作', '旅行'],
      postings,
    });

    const suggestions = store.listSuggestions();
    expect([...suggestions.tags].sort()).toEqual(['工作', '旅行']);
    expect(suggestions.notes).toContain('午餐');
  });
});
