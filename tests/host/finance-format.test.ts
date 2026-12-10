import { describe, expect, it } from 'vitest';
import {
  formatCents,
  isValidDateKey,
  isValidMonthKey,
  monthRange,
  parseMoneyToCents,
  shiftMonthKey,
  transactionDedupeHash,
} from '../../apps/desktop-host/src/finance-format';

describe('finance format', () => {
  it('parses money into integer cents', () => {
    expect(parseMoneyToCents('12.34')).toBe(1234);
    expect(parseMoneyToCents('-1,234.5')).toBe(-123450);
    expect(parseMoneyToCents('¥ 8')).toBe(800);
    expect(parseMoneyToCents(3.5)).toBe(350);
    expect(() => parseMoneyToCents('1.234')).toThrow('金额格式无效');
    expect(() => parseMoneyToCents('abc')).toThrow('金额格式无效');
    expect(() => parseMoneyToCents('')).toThrow('金额不能为空');
  });

  it('formats cents without floating point drift', () => {
    expect(formatCents(1234)).toBe('12.34');
    expect(formatCents(-1234)).toBe('-12.34');
    expect(formatCents(5)).toBe('0.05');
    expect(formatCents(0)).toBe('0.00');
  });

  it('validates dates and months', () => {
    expect(isValidDateKey('2026-12-10')).toBe(true);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidMonthKey('2026-12')).toBe(true);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(monthRange('2026-12')).toEqual({
      start: '2026-12-01',
      end: '2027-01-01',
    });
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
  });

  it('hashes simple transactions for import dedupe', () => {
    const base = {
      accountId: 'acc',
      date: '2026-12-10',
      direction: 'expense' as const,
      amountMinor: 2050,
      payee: '早餐',
      note: '',
    };
    const hash = transactionDedupeHash(base);
    expect(hash).toHaveLength(64);
    expect(transactionDedupeHash({ ...base })).toBe(hash);
    expect(
      transactionDedupeHash({ ...base, direction: 'income' }),
    ).not.toBe(hash);
    expect(transactionDedupeHash({ ...base, amountMinor: 2051 })).not.toBe(
      hash,
    );
  });
});
