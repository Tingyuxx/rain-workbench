import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '@workbench/storage';
import { FinanceStore } from '../../apps/desktop-host/src/finance-store';
import { financeMigrations } from '../../apps/desktop-host/src/finance-schema';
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
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-finance-tpl-'));
  store = new FinanceStore(dir);
  store.init();
});

afterEach(async () => {
  store.close();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('finance templates and presets', () => {
  it('saves, lists, updates and deletes templates', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const template = store.saveTemplate({
      name: '午餐',
      kind: 'expense',
      accountId: cash.id,
      categoryId: 'cat-food',
      payee: '餐厅',
      note: '午饭',
      tags: ['工作', ' 工作 ', '日常'],
    });
    expect(template.source).toBe('template');
    expect([...template.tags].sort()).toEqual(['工作', '日常']);
    expect(store.listTemplates()).toHaveLength(1);

    const updated = store.saveTemplate({
      id: template.id,
      name: '午餐2',
      kind: 'expense',
      accountId: cash.id,
      categoryId: 'cat-food',
    });
    expect(updated.name).toBe('午餐2');

    store.deleteTemplate(template.id);
    expect(store.listTemplates()).toHaveLength(0);
  });

  it('builds recent presets from simple transactions only', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    const bank = createAccount('工资卡', 'bank', '0.00');
    const today = localTodayKey();

    store.saveTransaction({
      date: today,
      payee: '午餐',
      postings: [
        { accountId: cash.id, amount: '-10.00' },
        { categoryId: 'cat-food', amount: '10.00' },
      ],
    });
    store.saveTransaction({
      date: today,
      payee: '午餐',
      postings: [
        { accountId: cash.id, amount: '-10.00' },
        { categoryId: 'cat-food', amount: '10.00' },
      ],
    });
    store.saveTransaction({
      date: today,
      payee: '转账',
      postings: [
        { accountId: bank.id, amount: '-20.00' },
        { accountId: cash.id, amount: '20.00' },
      ],
    });
    // 拆分交易（3 条分录）不进入最近项
    store.saveTransaction({
      date: today,
      payee: '拆分',
      postings: [
        { accountId: cash.id, amount: '-30.00' },
        { categoryId: 'cat-food', amount: '10.00' },
        { categoryId: 'cat-transport', amount: '20.00' },
      ],
    });

    const presets = store.listPresets().recent;
    expect(presets.filter((preset) => preset.kind === 'expense')).toHaveLength(
      1,
    );
    expect(presets.some((preset) => preset.kind === 'transfer')).toBe(true);
    expect(presets.some((preset) => preset.payee === '拆分')).toBe(false);
    expect(presets.find((preset) => preset.kind === 'transfer')).toMatchObject({
      accountId: bank.id,
      toAccountId: cash.id,
    });
  });

  it('skips adjust transactions in recent presets', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    store.adjustBalance({
      accountId: cash.id,
      targetBalance: '50.00',
      date: localTodayKey(),
    });
    expect(store.listPresets().recent).toEqual([]);
  });

  it('rejects templates that reference archived data', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    store.archiveAccount(cash.id, true);
    expect(() =>
      store.saveTemplate({
        name: '午餐',
        kind: 'expense',
        accountId: cash.id,
        categoryId: 'cat-food',
      }),
    ).toThrow();
  });

  it('rejects a template whose category kind does not match', () => {
    const cash = createAccount('现金', 'cash', '100.00');
    expect(() =>
      store.saveTemplate({
        name: '错配',
        kind: 'expense',
        accountId: cash.id,
        categoryId: 'cat-salary',
      }),
    ).toThrow();
  });

  it('falls back to empty tags for corrupted template rows', async () => {
    const badDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'workbench-finance-bad-'),
    );
    const db = openDatabase(
      path.join(badDir, 'finance.db'),
      financeMigrations,
    );
    db.prepare(
      `INSERT INTO transaction_templates (id, name, kind, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(
      'bad',
      '坏模板',
      'expense',
      'not-json',
      '2026-12-12T00:00:00.000Z',
      '2026-12-12T00:00:00.000Z',
    );
    db.close();

    const badStore = new FinanceStore(badDir);
    badStore.init();
    expect(badStore.listTemplates()[0].tags).toEqual([]);
    badStore.close();

    await fs.rm(badDir, { recursive: true, force: true });
  });

  it('upgrades an existing v2 database without losing data', async () => {
    const legacyDir = await fs.mkdtemp(
      path.join(os.tmpdir(), 'workbench-finance-v2-'),
    );
    const file = path.join(legacyDir, 'finance.db');
    const v2 = openDatabase(file, financeMigrations.slice(0, 2));
    v2.close();

    const upgraded = new FinanceStore(legacyDir);
    upgraded.init();
    expect(
      upgraded.listCategories(false).some((item) => item.id === 'cat-food'),
    ).toBe(true);
    expect(upgraded.listTemplates()).toEqual([]);
    upgraded.close();

    await fs.rm(legacyDir, { recursive: true, force: true });
  });
});
