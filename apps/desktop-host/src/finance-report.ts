import {
  currentMonthKey,
  monthRange,
  shiftMonthKey,
  type TransactionView,
} from './finance-format';

export interface MonthSummary {
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
}

export interface CategoryChild {
  id: string;
  name: string;
  amountMinor: number;
}

export interface CategoryTotal {
  id: string;
  name: string;
  kind: 'income' | 'expense';
  amountMinor: number;
  /** 大项下的子项明细（大项自身记账时为空数组）。 */
  children?: CategoryChild[];
}

export interface TagTotal {
  tag: string;
  amountMinor: number;
}

export interface DailyTotal {
  date: string;
  incomeMinor: number;
  expenseMinor: number;
  future: boolean;
}

export interface NetWorthPoint {
  month: string;
  netWorthMinor: number;
}

export function summarizeTransactions(
  transactions: TransactionView[],
): MonthSummary {
  let incomeMinor = 0;
  let expenseMinor = 0;
  for (const transaction of transactions) {
    for (const posting of transaction.postings) {
      if (posting.categoryKind === 'income') {
        incomeMinor += -posting.amountMinor;
      } else if (posting.categoryKind === 'expense') {
        expenseMinor += posting.amountMinor;
      }
      // 转账与余额调整不计入收支
    }
  }
  return {
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
  };
}

export function categoryTotals(
  transactions: TransactionView[],
  kind: 'income' | 'expense',
): CategoryTotal[] {
  const parents = new Map<string, CategoryTotal>();
  for (const transaction of transactions) {
    for (const posting of transaction.postings) {
      if (posting.categoryKind !== kind || !posting.categoryId) continue;
      const amount =
        kind === 'income' ? -posting.amountMinor : posting.amountMinor;
      // 子项归入大项；大项自身记账时 parent 为空
      const parentId = posting.categoryParentId ?? posting.categoryId;
      const parentName = posting.categoryParentId
        ? (posting.categoryParentName ?? '未分类')
        : (posting.categoryName ?? '未分类');

      let parent = parents.get(parentId);
      if (!parent) {
        parent = {
          id: parentId,
          name: parentName,
          kind,
          amountMinor: 0,
          children: [],
        };
        parents.set(parentId, parent);
      }
      parent.amountMinor += amount;

      if (posting.categoryParentId) {
        const children = parent.children!;
        const existing = children.find(
          (item) => item.id === posting.categoryId,
        );
        if (existing) existing.amountMinor += amount;
        else
          children.push({
            id: posting.categoryId,
            name: posting.categoryName ?? '未分类',
            amountMinor: amount,
          });
      }
    }
  }

  return [...parents.values()]
    .filter((item) => item.amountMinor !== 0)
    .map((item) => ({
      ...item,
      children: item.children!
        .filter((child) => child.amountMinor !== 0)
        .sort((a, b) => b.amountMinor - a.amountMinor),
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor);
}

/** 按标签汇总收支：只累加对应 kind 的分类分录，转账与调整不计。 */
export function tagTotals(
  transactions: TransactionView[],
  kind: 'income' | 'expense',
): TagTotal[] {
  const totals = new Map<string, number>();
  for (const transaction of transactions) {
    const tags = transaction.tags ?? [];
    if (tags.length === 0) continue;
    for (const posting of transaction.postings) {
      if (posting.categoryKind !== kind) continue;
      const amount =
        kind === 'income' ? -posting.amountMinor : posting.amountMinor;
      for (const tag of tags) totals.set(tag, (totals.get(tag) ?? 0) + amount);
    }
  }
  return [...totals.entries()]
    .map(([tag, amountMinor]) => ({ tag, amountMinor }))
    .filter((item) => item.amountMinor !== 0)
    .sort((a, b) => b.amountMinor - a.amountMinor);
}

export function dailyTotals(
  transactions: TransactionView[],
  month: string,
  todayKey: string,
): DailyTotal[] {
  const { start } = monthRange(month);
  const [year, monthNumber] = month.split('-').map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  const result: DailyTotal[] = [];
  for (let day = 1; day <= days; day += 1) {
    const date = `${start.slice(0, 8)}${String(day).padStart(2, '0')}`;
    result.push({
      date,
      incomeMinor: 0,
      expenseMinor: 0,
      future: date > todayKey,
    });
  }
  const index = new Map(result.map((item) => [item.date, item]));
  for (const transaction of transactions) {
    const day = index.get(transaction.date);
    if (!day) continue;
    for (const posting of transaction.postings) {
      if (posting.categoryKind === 'income') {
        day.incomeMinor += -posting.amountMinor;
      } else if (posting.categoryKind === 'expense') {
        day.expenseMinor += posting.amountMinor;
      }
    }
  }
  return result;
}

function monthEndDate(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const last = new Date(year, monthNumber, 0);
  return `${month}-${String(last.getDate()).padStart(2, '0')}`;
}

export function buildNetWorthTrend(
  netWorthAt: (dateKey: string) => number,
  todayKey: string,
  months = 6,
): NetWorthPoint[] {
  return buildNetWorthTrendWith(
    (dateKeys) => dateKeys.map(netWorthAt),
    todayKey,
    months,
  );
}

/**
 * 批量版本：一次拿到所有月初/月末的净资产，适合用单条 SQL 聚合。
 */
export function buildNetWorthTrendWith(
  netWorthSeries: (dateKeys: string[]) => number[],
  todayKey: string,
  months = 6,
): NetWorthPoint[] {
  const current = currentMonthKey(todayKey);
  const points: Array<{ month: string; end: string }> = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const month = shiftMonthKey(current, -offset);
    const end = monthEndDate(month);
    points.push({ month, end: end > todayKey ? todayKey : end });
  }
  const values = netWorthSeries(points.map((point) => point.end));
  return points.map((point, index) => ({
    month: point.month,
    netWorthMinor: values[index] ?? 0,
  }));
}
