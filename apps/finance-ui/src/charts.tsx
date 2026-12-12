import { useState } from 'react';
import { categoryIcon } from './icons';
import { formatCents, shortMonth } from './money';
import type {
  AccountTotal,
  Category,
  CategoryTotal,
  DailyTotal,
  NetWorthPoint,
  TagTotal,
  YearMonthTotal,
} from './types';

export function NetWorthBars({ points }: { points: NetWorthPoint[] }) {
  const max = Math.max(
    ...points.map((point) => Math.abs(point.netWorthMinor)),
    1,
  );
  return (
    <div className="net-bars">
      {points.map((point) => {
        const height = Math.max(
          (Math.abs(point.netWorthMinor) / max) * 100,
          point.netWorthMinor === 0 ? 2 : 6,
        );
        return (
          <div className="net-bar-item" key={point.month}>
            <span
              className={`net-bar${point.netWorthMinor < 0 ? ' negative' : ''}`}
              style={{ height: `${height}%` }}
            />
            <small>{shortMonth(point.month)}</small>
            <em>{formatCents(point.netWorthMinor)}</em>
          </div>
        );
      })}
    </div>
  );
}

export function CategoryBars({
  items,
  categories,
  tone,
}: {
  items: CategoryTotal[];
  categories: Category[];
  tone: 'income' | 'expense';
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0);
  if (items.length === 0) {
    return <p className="fin-empty">本月还没有数据</p>;
  }

  function renderBar(
    key: string,
    id: string,
    name: string,
    amount: number,
    nested: boolean,
    hasChildren: boolean,
  ) {
    const share = total > 0 ? (amount / total) * 100 : 0;
    const Icon = categoryIcon(
      categories.find((category) => category.id === id)?.icon ?? 'more',
    );
    return (
      <li key={key} className={nested ? 'category-bar-child' : ''}>
        <span className={`category-dot ${tone}`}>
          <Icon size={13} />
        </span>
        <span className="category-name">{name}</span>
        {hasChildren && (
          <button
            className="category-expand"
            aria-label={expanded[id] ? '收起子分类' : '展开子分类'}
            aria-expanded={Boolean(expanded[id])}
            data-testid={`finance-category-expand-${id}`}
            onClick={() =>
              setExpanded((current) => ({ ...current, [id]: !current[id] }))
            }
          >
            {expanded[id] ? '−' : '+'}
          </button>
        )}
        <span className="category-track">
          <span
            className={`category-fill ${tone}`}
            style={{ width: `${share}%` }}
          />
        </span>
        <span className="category-amount">
          {formatCents(amount)}
          <small>{Math.round(share)}%</small>
        </span>
      </li>
    );
  }

  return (
    <ul className="category-bars">
      {items.flatMap((item) => {
        const parent = renderBar(
          item.id,
          item.id,
          item.name,
          item.amountMinor,
          false,
          Boolean(item.children?.length),
        );
        if (!expanded[item.id] || !item.children) return [parent];
        return [
          parent,
          ...item.children.map((child) =>
            renderBar(
              `${item.id}-${child.id}`,
              child.id,
              child.name,
              child.amountMinor,
              true,
              false,
            ),
          ),
        ];
      })}
    </ul>
  );
}

export function TagBars({
  items,
  tone,
}: {
  items: TagTotal[];
  tone: 'income' | 'expense';
}) {
  if (items.length === 0) {
    return <p className="fin-empty">本月还没有标签数据</p>;
  }
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0);
  return (
    <ul className="category-bars">
      {items.map((item) => {
        const share = total > 0 ? (item.amountMinor / total) * 100 : 0;
        return (
          <li key={item.tag}>
            <span className="tx-tag">{item.tag}</span>
            <span className="category-track">
              <span
                className={`category-fill ${tone}`}
                style={{ width: `${share}%` }}
              />
            </span>
            <span className="category-amount">
              {formatCents(item.amountMinor)}
              <small>{Math.round(share)}%</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function MonthlyBars({ months }: { months: YearMonthTotal[] }) {
  const max = Math.max(
    ...months.map((month) => Math.max(month.incomeMinor, month.expenseMinor)),
    1,
  );
  return (
    <div className="month-bars" aria-label="月度收支">
      {months.map((month) => (
        <div
          className={`month-bar-item${month.future ? ' future' : ''}`}
          key={month.month}
        >
          <span className="month-bar-pair">
            <span
              className="month-bar income"
              style={{
                height: `${Math.max((month.incomeMinor / max) * 100, month.incomeMinor > 0 ? 4 : 1)}%`,
              }}
            />
            <span
              className="month-bar expense"
              style={{
                height: `${Math.max((month.expenseMinor / max) * 100, month.expenseMinor > 0 ? 4 : 1)}%`,
              }}
            />
          </span>
          <small>{Number(month.month.slice(5))}月</small>
        </div>
      ))}
    </div>
  );
}

export function AccountBars({ items }: { items: AccountTotal[] }) {
  if (items.length === 0) {
    return <p className="fin-empty">没有账户数据</p>;
  }
  const max = Math.max(...items.map((item) => item.expenseMinor), 1);
  return (
    <ul className="category-bars">
      {items.map((item) => (
        <li key={item.id}>
          <span className="category-name">{item.name}</span>
          <span className="category-track">
            <span
              className="category-fill expense"
              style={{ width: `${(item.expenseMinor / max) * 100}%` }}
            />
          </span>
          <span className="category-amount">
            {formatCents(item.expenseMinor)}
            <small>收入 {formatCents(item.incomeMinor)}</small>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DailyBars({ daily }: { daily: DailyTotal[] }) {
  const max = Math.max(...daily.map((day) => day.expenseMinor), 1);
  return (
    <div className="daily-bars" aria-label="每日支出趋势">
      {daily.map((day) => (
        <span
          key={day.date}
          className={`daily-bar${day.future ? ' future' : ''}`}
          title={`${day.date}：支出 ${formatCents(
            day.expenseMinor,
          )}，收入 ${formatCents(day.incomeMinor)}`}
        >
          <span
            style={{
              height: `${Math.max(
                (day.expenseMinor / max) * 100,
                day.expenseMinor > 0 ? 4 : 1,
              )}%`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
