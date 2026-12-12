import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FinanceStore } from '../../apps/desktop-host/src/finance-store';
import { localTodayKey } from '../../apps/desktop-host/src/finance-format';

let dir: string;
let store: FinanceStore;

function account(
  name: string,
  type: 'cash' | 'bank',
  opening: string,
) {
  return store.saveAccount({ name, type, openingBalance: opening });
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-finance-search-'));
  store = new FinanceStore(dir);
  store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('finance search', () => {
  function seed() {
    const cash = account('现金', 'cash', '1000.00');
    const bank = account('工资卡', 'bank', '0.00');
    const today = localTodayKey();
    const child = store.saveCategory({
      name: '早餐',
      kind: 'expense',
      parentId: 'cat-food',
    });

    const lunch = store.saveTransaction({
      date: today,
      payee: '午餐',
      note: '午饭',
      tags: ['工作'],
      postings: [
        { accountId: cash.id, amount: '-10.00' },
        { categoryId: 'cat-food', amount: '10.00' },
      ],
    });
    const salary = store.saveTransaction({
      date: today,
      payee: '工资',
      tags: ['工作', '收入'],
      postings: [
        { accountId: bank.id, amount: '2000.00' },
        { categoryId: 'cat-salary', amount: '-2000.00' },
      ],
    });
    const transfer = store.saveTransaction({
      date: today,
      payee: '转账',
      postings: [
        { accountId: bank.id, amount: '-100.00' },
        { accountId: cash.id, amount: '100.00' },
      ],
    });
    const breakfast = store.saveTransaction({
      date: today,
      payee: '早餐',
      postings: [
        { accountId: cash.id, amount: '-25.00' },
        { categoryId: child.id, amount: '25.00' },
      ],
    });
    return { cash, bank, lunch, salary, transfer, breakfast };
  }

  it('filters by keyword, kind, account and tag', () => {
    const { cash } = seed();
    expect(store.searchTransactions({ query: '午餐' })).toHaveLength(1);
    expect(store.searchTransactions({ kind: 'income' })).toHaveLength(1);
    expect(
      store.searchTransactions({ accountId: cash.id }).map(
        (item) => item.payee,
      ),
    ).toEqual(expect.arrayContaining(['午餐', '转账', '早餐']));
    expect(store.searchTransactions({ tag: '工作' })).toHaveLength(2);
  });

  it('matches a parent category together with its children', () => {
    const { breakfast } = seed();
    const results = store.searchTransactions({ categoryId: 'cat-food' });
    expect(results.map((item) => item.id)).toContain(breakfast.id);
    expect(results).toHaveLength(2);
  });

  it('filters by amount range and date range', () => {
    seed();
    const byAmount = store.searchTransactions({
      minAmount: '20.00',
      maxAmount: '30.00',
    });
    expect(byAmount.map((item) => item.payee)).toEqual(['早餐']);

    const today = localTodayKey();
    expect(store.searchTransactions({ from: today, to: today })).toHaveLength(
      4,
    );
    expect(
      store.searchTransactions({ from: '2099-01-01', to: '2099-12-31' }),
    ).toHaveLength(0);
  });

  it('skips soft-deleted transactions', () => {
    const { lunch } = seed();
    store.deleteTransaction(lunch.id);
    expect(store.searchTransactions({ query: '午餐' })).toHaveLength(0);
  });
});
