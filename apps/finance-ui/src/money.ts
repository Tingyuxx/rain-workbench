import type { AccountType } from './types';

export function formatCents(cents: number, signed = false): string {
  const abs = Math.abs(cents);
  const value = `${Math.floor(abs / 100).toLocaleString('zh-CN')}.${String(
    abs % 100,
  ).padStart(2, '0')}`;
  if (cents < 0) return `-${value}`;
  return signed ? `+${value}` : value;
}

export function formatInput(cents: number): string {
  return (Math.abs(cents) / 100).toFixed(2);
}

export function todayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function currentMonthKey(): string {
  return todayKey().slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(year, value - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string): string {
  const [year, value] = month.split('-').map(Number);
  return `${year} 年 ${value} 月`;
}

export function shortMonth(month: string): string {
  return `${Number(month.slice(5, 7))} 月`;
}

export function dateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const week = ['日', '一', '二', '三', '四', '五', '六'][
    new Date(year, month - 1, day).getDay()
  ];
  return `${month} 月 ${day} 日 · 周${week}`;
}

export function weekdayOf(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).getDay();
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: '现金',
  bank: '银行卡',
  credit: '信用卡',
  loan: '贷款',
  investment: '投资',
};

export function isLiability(type: AccountType): boolean {
  return type === 'credit' || type === 'loan';
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
