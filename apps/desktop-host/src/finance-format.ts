import { createHash } from 'node:crypto';

export type AccountType = 'cash' | 'bank' | 'credit' | 'loan' | 'investment';
export type CategoryKind = 'income' | 'expense' | 'adjust';
export type TransactionKind = 'income' | 'expense' | 'transfer' | 'adjust';

export const ACCOUNT_TYPES: AccountType[] = [
  'cash',
  'bank',
  'credit',
  'loan',
  'investment',
];

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  openingBalanceMinor: number;
  archived: boolean;
  sort: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountView extends Account {
  balanceMinor: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  hidden: boolean;
  archived: boolean;
  sort: number;
  /** 父分类 id；null/undefined 表示大项。最多两级。 */
  parentId?: string | null;
}

export interface PostingInput {
  accountId?: string;
  categoryId?: string;
  amount: string | number;
}

export interface PostingView {
  accountId?: string;
  accountName?: string;
  categoryId?: string;
  categoryName?: string;
  categoryKind?: CategoryKind;
  /** 子分类所属大项的 id/name（大项自身记账时为空）。 */
  categoryParentId?: string;
  categoryParentName?: string;
  amountMinor: number;
}

export interface TransactionView {
  id: string;
  date: string;
  payee: string;
  note: string;
  kind: TransactionKind;
  amountMinor: number;
  postings: PostingView[];
  /** 交易标签（自由文本）。 */
  tags?: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CENTS = 1_000_000_000_000;

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function localTodayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function isValidMonthKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

/** 返回 [本月第一天, 下月第一天) 的日期区间。 */
export function monthRange(month: string): { start: string; end: string } {
  const [year, monthNumber] = month.split('-').map(Number);
  const nextYear = monthNumber === 12 ? year + 1 : year;
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
  return {
    start: `${month}-01`,
    end: `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`,
  };
}

export function currentMonthKey(todayKey: string): string {
  return todayKey.slice(0, 7);
}

export function shiftMonthKey(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function parseMoneyToCents(input: string | number): number {
  let cents: number;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('金额无效');
    cents = Math.round(input * 100);
  } else {
    const raw = input.trim();
    if (!raw) throw new Error('金额不能为空');
    const normalized = raw.replace(/[,\s¥￥]/g, '');
    if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) {
      throw new Error('金额格式无效');
    }
    const negative = normalized.startsWith('-');
    const [intPart, decPart = ''] = (
      negative ? normalized.slice(1) : normalized
    ).split('.');
    if (intPart.length > 12) throw new Error('金额过大');
    cents =
      Number(intPart) * 100 + Number(decPart.padEnd(2, '0').slice(0, 2));
    if (negative) cents = -cents;
  }
  if (!Number.isSafeInteger(cents) || Math.abs(cents) > MAX_CENTS) {
    throw new Error('金额过大');
  }
  return cents;
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function transactionDedupeHash(input: {
  accountId: string;
  date: string;
  direction: 'income' | 'expense';
  amountMinor: number;
  payee: string;
  note: string;
}): string {
  const base = [
    input.accountId,
    input.date,
    input.direction,
    Math.abs(input.amountMinor),
    input.payee.trim(),
    input.note.trim(),
  ].join('|');
  return createHash('sha256').update(base).digest('hex');
}

export function assertAccountType(value: string): AccountType {
  if (!ACCOUNT_TYPES.includes(value as AccountType)) {
    throw new Error('账户类型无效');
  }
  return value as AccountType;
}
