import { describe, expect, it } from 'vitest';
import {
  accountTotals,
  buildYearReport,
  heatmapTotals,
  savingsRate,
  yearMonthlyTotals,
} from '../../apps/desktop-host/src/finance-year';
import type { TransactionView } from '../../apps/desktop-host/src/finance-format';

function expense(
  date: string,
  amount: number,
  accountId = 'cash',
): TransactionView {
  return {
    id: `e-${date}-${amount}-${accountId}`,
    date,
    payee: '',
    note: '',
    kind: 'expense',
    amountMinor: amount,
    postings: [
      {
        accountId,
        accountName: accountId === 'bank' ? '工资卡' : '现金',
        amountMinor: -amount,
      },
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
    payee: '',
    note: '',
    kind: 'income',
    amountMinor: amount,
    postings: [
      {
        accountId: 'bank',
        accountName: '工资卡',
        amountMinor: amount,
      },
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
  date: '2027-01-10',
  payee: '',
  note: '',
  kind: 'transfer',
  amountMinor: 1000,
  postings: [
    { accountId: 'bank', accountName: '工资卡', amountMinor: -1000 },
    { accountId: 'cash', accountName: '现金', amountMinor: 1000 },
  ],
};

describe('finance year report', () => {
  it('aggregates monthly totals and savings rate', () => {
    const months = yearMonthlyTotals(
      [expense('2027-01-05', 1000), income('2027-01-06', 5000)],
      '2027',
      '2027-06-15',
    );
    expect(months[0]).toMatchObject({
      month: '2027-01',
      incomeMinor: 5000,
      expenseMinor: 1000,
      netMinor: 4000,
      future: false,
    });
    expect(months[11]).toMatchObject({ month: '2027-12', future: true });
    expect(savingsRate(5000, 1000)).toBeCloseTo(0.8, 4);
    expect(savingsRate(0, 100)).toBe(0);
  });

  it('builds a full-year heatmap with future flags', () => {
    const cells = heatmapTotals(
      [expense('2028-02-10', 300)],
      '2028',
      '2028-02-10',
    );
    expect(cells).toHaveLength(366);
    expect(cells.find((cell) => cell.date === '2028-02-10')).toMatchObject({
      expenseMinor: 300,
      future: false,
    });
    expect(cells.find((cell) => cell.date === '2028-02-11')?.future).toBe(true);
  });

  it('totals accounts while excluding transfers and adjustments', () => {
    const adjust: TransactionView = {
      id: 'a1',
      date: '2027-01-11',
      payee: '',
      note: '',
      kind: 'adjust',
      amountMinor: 500,
      postings: [
        { accountId: 'cash', accountName: '现金', amountMinor: 500 },
        {
          categoryId: 'cat-adjust',
          categoryName: '余额调整',
          categoryKind: 'adjust',
          amountMinor: -500,
        },
      ],
    };
    const items = accountTotals([
      expense('2027-01-05', 1000, 'cash'),
      income('2027-01-06', 5000),
      transfer,
      adjust,
    ]);
    expect(items.find((item) => item.id === 'cash')).toMatchObject({
      expenseMinor: 1000,
      incomeMinor: 0,
    });
    expect(items.find((item) => item.id === 'bank')).toMatchObject({
      incomeMinor: 5000,
      expenseMinor: 0,
    });
  });

  it('builds the full year report', () => {
    const report = buildYearReport(
      '2027',
      [expense('2027-03-01', 2000), income('2027-03-02', 8000)],
      '2027-06-15',
    );
    expect(report.totals).toMatchObject({
      incomeMinor: 8000,
      expenseMinor: 2000,
      netMinor: 6000,
    });
    expect(report.heatmap).toHaveLength(365);
    expect(report.byAccount.length).toBeGreaterThan(0);
  });
});
