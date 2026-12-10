import { describe, expect, it } from 'vitest';
import {
  parseCsv,
  parseCsvAmount,
  parseCsvDate,
  prepareImportRows,
  previewCsv,
} from '../../apps/desktop-host/src/finance-csv';
import {
  localTodayKey,
  transactionDedupeHash,
  type Category,
} from '../../apps/desktop-host/src/finance-format';

const categories: Category[] = [
  {
    id: 'food',
    name: '餐饮',
    kind: 'expense',
    icon: 'utensils',
    hidden: false,
    archived: false,
    sort: 0,
  },
  {
    id: 'other-expense',
    name: '其他',
    kind: 'expense',
    icon: 'more',
    hidden: false,
    archived: false,
    sort: 1,
  },
  {
    id: 'salary',
    name: '工资',
    kind: 'income',
    icon: 'wallet',
    hidden: false,
    archived: false,
    sort: 0,
  },
  {
    id: 'other-income',
    name: '其他',
    kind: 'income',
    icon: 'more',
    hidden: false,
    archived: false,
    sort: 1,
  },
];

const baseMapping = {
  dateColumn: 0,
  amountColumn: 1,
  payeeColumn: 2,
  dateFormat: 'YYYY-MM-DD' as const,
};

describe('finance csv', () => {
  it('parses quoted fields, CRLF and a BOM', () => {
    const text =
      '\uFEFFdate,amount,payee,note\r\n2026-12-01,-12.30,"早餐, 包子","说 ""好"""\r\n';
    expect(parseCsv(text)).toEqual([
      ['date', 'amount', 'payee', 'note'],
      ['2026-12-01', '-12.30', '早餐, 包子', '说 "好"'],
    ]);
  });

  it('detects semicolon and tab delimiters', () => {
    expect(parseCsv('a;b;c\n1;2;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('previews headers and limits sample rows', () => {
    const lines = ['date,amount'];
    for (let index = 0; index < 25; index += 1) {
      lines.push(`2026-12-${String((index % 28) + 1).padStart(2, '0')},-1.00`);
    }
    const preview = previewCsv(lines.join('\n'));
    expect(preview.headers).toEqual(['date', 'amount']);
    expect(preview.rows).toHaveLength(20);
  });

  it('parses supported date formats', () => {
    expect(parseCsvDate('2026-12-10', 'YYYY-MM-DD')).toBe('2026-12-10');
    expect(parseCsvDate('2026/1/2', 'YYYY/MM/DD')).toBe('2026-01-02');
    expect(parseCsvDate('12/10/2026', 'MM/DD/YYYY')).toBe('2026-12-10');
    expect(parseCsvDate('20261210', 'YYYYMMDD')).toBe('2026-12-10');
    expect(() => parseCsvDate('2026-13-01', 'YYYY-MM-DD')).toThrow('日期');
  });

  it('parses signed, parenthesized and comma amounts', () => {
    expect(parseCsvAmount('-12.30')).toBe(-1230);
    expect(parseCsvAmount('(12.30)')).toBe(-1230);
    expect(parseCsvAmount('1,234.50')).toBe(123450);
    expect(parseCsvAmount('¥8')).toBe(800);
  });

  it('prepares rows from signed amounts and defaults', () => {
    const text =
      'date,amount,payee,note\n2026-12-01,-20.50,早餐,\n2026-12-02,2000.00,工资,\n';
    const result = prepareImportRows({
      text,
      mapping: baseMapping,
      accountId: 'acc',
      categories,
      defaultExpenseCategoryId: 'other-expense',
      defaultIncomeCategoryId: 'other-income',
    });
    expect(result.errorCount).toBe(0);
    expect(result.rows[0]).toMatchObject({
      direction: 'expense',
      amountMinor: 2050,
      categoryId: 'other-expense',
    });
    expect(result.rows[1]).toMatchObject({
      direction: 'income',
      amountMinor: 200000,
      categoryId: 'other-income',
    });
  });

  it('matches category names and direction columns', () => {
    const text =
      'date,amount,category,direction\n2026-12-01,20.50,餐饮,支出\n2026-12-02,2000.00,工资,收入\n';
    const result = prepareImportRows({
      text,
      mapping: {
        dateColumn: 0,
        amountColumn: 1,
        categoryColumn: 2,
        directionColumn: 3,
        dateFormat: 'YYYY-MM-DD',
      },
      accountId: 'acc',
      categories,
      defaultExpenseCategoryId: 'other-expense',
      defaultIncomeCategoryId: 'other-income',
    });
    expect(result.rows[0]).toMatchObject({
      direction: 'expense',
      categoryId: 'food',
    });
    expect(result.rows[1]).toMatchObject({
      direction: 'income',
      categoryId: 'salary',
    });
  });

  it('skips future rows and reports errors', () => {
    const result = prepareImportRows({
      text: 'date,amount\n2099-01-01,-10.00\n',
      mapping: baseMapping,
      accountId: 'acc',
      categories,
      defaultExpenseCategoryId: 'other-expense',
      defaultIncomeCategoryId: 'other-income',
    });
    expect(result.rows).toHaveLength(0);
    expect(result.errorCount).toBe(1);
    expect(result.errors[0]).toContain('未来');
  });

  it('skips duplicates inside the file and against existing rows', () => {
    const today = localTodayKey();
    const text = `date,amount,payee,note\n${today},-10.00,咖啡,\n${today},-10.00,咖啡,\n`;
    const result = prepareImportRows({
      text,
      mapping: baseMapping,
      accountId: 'acc',
      categories,
      defaultExpenseCategoryId: 'other-expense',
      defaultIncomeCategoryId: 'other-income',
    });
    expect(result.rows).toHaveLength(1);
    expect(result.skipped).toBe(1);

    const hash = transactionDedupeHash({
      accountId: 'acc',
      date: today,
      direction: 'expense',
      amountMinor: 1000,
      payee: '咖啡',
      note: '',
    });
    const existing = prepareImportRows({
      text,
      mapping: baseMapping,
      accountId: 'acc',
      categories,
      defaultExpenseCategoryId: 'other-expense',
      defaultIncomeCategoryId: 'other-income',
      existingHashes: new Set([hash]),
    });
    expect(existing.rows).toHaveLength(0);
    expect(existing.skipped).toBe(2);
  });

  it('rejects unclosed or misplaced quotes', () => {
    expect(() => parseCsv('a,b\n"unclosed,2')).toThrow('引号未闭合');
    expect(() => parseCsv('a,b\nx"y,2')).toThrow('引号位置无效');
  });
});
