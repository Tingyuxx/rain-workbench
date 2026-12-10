import { describe, expect, it } from 'vitest';
import {
  buildNetWorthTrend,
  buildNetWorthTrendWith,
  categoryTotals,
  dailyTotals,
  summarizeTransactions,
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
      { id: 'food', name: '餐饮', kind: 'expense', amountMinor: 13000 },
    ]);
    expect(categoryTotals(transactions, 'income')).toEqual([
      { id: 'salary', name: '工资', kind: 'income', amountMinor: 200000 },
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
});
