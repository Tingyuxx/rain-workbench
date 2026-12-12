import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FinanceStore } from '../../apps/desktop-host/src/finance-store';
import { localTodayKey } from '../../apps/desktop-host/src/finance-format';

let dir: string;
let store: FinanceStore;

function createAccount(
  name: string,
  type: 'cash' | 'bank' | 'credit' | 'loan' | 'investment',
  opening: string,
) {
  return store.saveAccount({ name, type, openingBalance: opening });
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-finance-tags-'));
  store = new FinanceStore(dir);
  store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('finance categories and tags', () => {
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

  it('rejects self-referencing and archived parents', () => {
    const parent = store.saveCategory({ name: '餐饮', kind: 'expense' });
    expect(() =>
      store.saveCategory({
        id: parent.id,
        name: '餐饮',
        kind: 'expense',
        parentId: parent.id,
      }),
    ).toThrow();

    store.archiveCategory(parent.id, true);
    expect(() =>
      store.saveCategory({ name: '子项', kind: 'expense', parentId: parent.id }),
    ).toThrow();
  });

  it('keeps the parent on undefined and promotes on null', () => {
    const parent = store.saveCategory({ name: '餐饮', kind: 'expense' });
    const child = store.saveCategory({
      name: '早餐',
      kind: 'expense',
      parentId: parent.id,
    });

    // undefined 表示不改父
    const kept = store.saveCategory({
      id: child.id,
      name: '早餐2',
      kind: 'expense',
    });
    expect(kept.parentId).toBe(parent.id);

    // null 表示提升为大项
    const promoted = store.saveCategory({
      id: child.id,
      name: '早餐3',
      kind: 'expense',
      parentId: null,
    });
    expect(promoted.parentId ?? null).toBeNull();
  });

  it('rejects transactions on a child whose parent is archived', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const parent = store.saveCategory({ name: '餐饮', kind: 'expense' });
    const child = store.saveCategory({
      name: '早餐',
      kind: 'expense',
      parentId: parent.id,
    });
    store.archiveCategory(parent.id, true);

    expect(() =>
      store.saveTransaction({
        date: localTodayKey(),
        postings: [
          { accountId: cash.id, amount: '-10.00' },
          { categoryId: child.id, amount: '10.00' },
        ],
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
