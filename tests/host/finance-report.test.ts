import { describe, expect, it } from 'vitest';
import {
  buildNetWorthTrend,
  buildNetWorthTrendWith,
  categoryTotals,
  dailyTotals,
  summarizeTransactions,
  tagTotals,
} from '../../apps/desktop-host/src/finance-report';
import type { TransactionView } from '../../apps/desktop-host/src/finance-format';

function expense(date: string, amount: number): TransactionView {
  return {
    id: `e-${date}-${amount}`,
    date,
    payee: '午餐',
    note: '',
    kind: 'expense',
    amountMinor: amount,
    postings: [
      { accountId: 'cash', accountName: '现金', amountMinor: -amount },
      {
        categoryId: 'food',
        categoryName: '餐饮',
        categoryKind: 'expense',
        amountMinor: amount,
      },
    ],
  };
}

function income(date: string, amount: number): TransactionView {
  return {
    id: `i-${date}-${amount}`,
    date,
    payee: '工资',
    note: '',
    kind: 'income',
    amountMinor: amount,
    postings: [
      { accountId: 'bank', accountName: '工资卡', amountMinor: amount },
      {
        categoryId: 'salary',
        categoryName: '工资',
        categoryKind: 'income',
        amountMinor: -amount,
      },
    ],
  };
}

const transfer: TransactionView = {
  id: 't1',
  date: '2026-12-10',
  payee: '转账',
  note: '',
  kind: 'transfer',
  amountMinor: 10000,
  postings: [
    { accountId: 'bank', accountName: '工资卡', amountMinor: -10000 },
    { accountId: 'cash', accountName: '现金', amountMinor: 10000 },
  ],
};

const adjust: TransactionView = {
  id: 'a1',
  date: '2026-12-10',
  payee: '余额调整',
  note: '',
  kind: 'adjust',
  amountMinor: 20000,
  postings: [
    { accountId: 'invest', accountName: '基金', amountMinor: 20000 },
    {
      categoryId: 'adjust',
      categoryName: '余额调整',
      categoryKind: 'adjust',
      amountMinor: -20000,
    },
  ],
};

describe('finance report', () => {
  it('summarizes only income and expense categories', () => {
    const summary = summarizeTransactions([
      expense('2026-12-01', 5000),
      income('2026-12-02', 200000),
      transfer,
      adjust,
    ]);
    expect(summary).toEqual({
      incomeMinor: 200000,
      expenseMinor: 5000,
      netMinor: 195000,
    });
  });

  it('groups category totals and sorts descending', () => {
    const transactions = [
      expense('2026-12-01', 5000),
      expense('2026-12-02', 8000),
      income('2026-12-02', 200000),
      transfer,
      adjust,
    ];
    expect(categoryTotals(transactions, 'expense')).toEqual([
      {
        id: 'food',
        name: '餐饮',
        kind: 'expense',
        amountMinor: 13000,
        children: [],
      },
    ]);
    expect(categoryTotals(transactions, 'income')).toEqual([
      {
        id: 'salary',
        name: '工资',
        kind: 'income',
        amountMinor: 200000,
        children: [],
      },
    ]);
  });

  it('builds daily totals and marks future days', () => {
    const daily = dailyTotals(
      [expense('2026-12-01', 5000), income('2026-12-10', 200000)],
      '2026-12',
      '2026-12-10',
    );
    expect(daily).toHaveLength(31);
    expect(daily[0]).toMatchObject({
      date: '2026-12-01',
      expenseMinor: 5000,
      incomeMinor: 0,
      future: false,
    });
    expect(daily[9]).toMatchObject({
      date: '2026-12-10',
      expenseMinor: 0,
      incomeMinor: 200000,
      future: false,
    });
    expect(daily[10]).toMatchObject({ date: '2026-12-11', future: true });
  });

  it('builds a six-month net worth trend ending at today', () => {
    const points = buildNetWorthTrend(
      (dateKey) => {
        if (dateKey === '2026-11-30') return 100;
        if (dateKey === '2026-12-10') return 200;
        return 300;
      },
      '2026-12-10',
      3,
    );
    expect(points).toEqual([
      { month: '2026-10', netWorthMinor: 300 },
      { month: '2026-11', netWorthMinor: 100 },
      { month: '2026-12', netWorthMinor: 200 },
    ]);
  });

  it('fetches the whole net worth trend in one batch call', () => {
    const calls: string[][] = [];
    const points = buildNetWorthTrendWith(
      (dateKeys) => {
        calls.push(dateKeys);
        return dateKeys.map((key) =>
          key === '2026-11-30' ? 100 : key === '2026-12-10' ? 200 : 300,
        );
      },
      '2026-12-10',
      3,
    );
    expect(calls).toEqual([
      ['2026-10-31', '2026-11-30', '2026-12-10'],
    ]);
    expect(points).toEqual([
      { month: '2026-10', netWorthMinor: 300 },
      { month: '2026-11', netWorthMinor: 100 },
      { month: '2026-12', netWorthMinor: 200 },
    ]);
  });

  it('rolls two-level categories up to their parent', () => {
    const child = (id: string, name: string, amount: number): TransactionView => ({
      id: `c-${id}`,
      date: '2026-12-10',
      payee: '',
      note: '',
      kind: 'expense',
      amountMinor: amount,
      postings: [
        { accountId: 'cash', accountName: '现金', amountMinor: -amount },
        {
          categoryId: id,
          categoryName: name,
          categoryKind: 'expense',
          categoryParentId: 'food',
          categoryParentName: '餐饮',
          amountMinor: amount,
        },
      ],
    });
    const direct: TransactionView = {
      id: 'd1',
      date: '2026-12-10',
      payee: '',
      note: '',
      kind: 'expense',
      amountMinor: 2000,
      postings: [
        { accountId: 'cash', accountName: '现金', amountMinor: -2000 },
        {
          categoryId: 'food',
          categoryName: '餐饮',
          categoryKind: 'expense',
          amountMinor: 2000,
        },
      ],
    };

    const totals = categoryTotals(
      [child('food-breakfast', '早餐', 3000), child('food-lunch', '午餐', 5000), direct],
      'expense',
    );
    expect(totals).toHaveLength(1);
    expect(totals[0]).toMatchObject({
      id: 'food',
      name: '餐饮',
      amountMinor: 10000,
    });
    expect(totals[0].children).toEqual([
      expect.objectContaining({ id: 'food-lunch', amountMinor: 5000 }),
      expect.objectContaining({ id: 'food-breakfast', amountMinor: 3000 }),
    ]);
  });

  it('totals by tag using category postings only', () => {
    const tagged: TransactionView = {
      id: 't-tag',
      date: '2026-12-10',
      payee: '',
      note: '',
      kind: 'expense',
      amountMinor: 4000,
      tags: ['旅行'],
      postings: [
        { accountId: 'cash', accountName: '现金', amountMinor: -4000 },
        {
          categoryId: 'food',
          categoryName: '餐饮',
          categoryKind: 'expense',
          amountMinor: 4000,
        },
      ],
    };
    const transfer: TransactionView = {
      id: 't-tr',
      date: '2026-12-10',
      payee: '',
      note: '',
      kind: 'transfer',
      amountMinor: 1000,
      tags: ['旅行'],
      postings: [
        { accountId: 'bank', accountName: '工资卡', amountMinor: -1000 },
        { accountId: 'cash', accountName: '现金', amountMinor: 1000 },
      ],
    };

    expect(tagTotals([tagged, transfer], 'expense')).toEqual([
      { tag: '旅行', amountMinor: 4000 },
    ]);
  });

  it('keeps negative child amounts under the parent', () => {
    const refund: TransactionView = {
      id: 'r1',
      date: '2026-12-10',
      payee: '',
      note: '',
      kind: 'expense',
      amountMinor: -500,
      postings: [
        { accountId: 'cash', accountName: '现金', amountMinor: 500 },
        {
          categoryId: 'food-lunch',
          categoryName: '午餐',
          categoryKind: 'expense',
          categoryParentId: 'food',
          categoryParentName: '餐饮',
          amountMinor: -500,
        },
      ],
    };

    const totals = categoryTotals([refund], 'expense');
    expect(totals[0]).toMatchObject({ id: 'food', amountMinor: -500 });
    expect(totals[0].children).toEqual([
      { id: 'food-lunch', name: '午餐', amountMinor: -500 },
    ]);
  });
});
