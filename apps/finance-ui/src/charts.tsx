import { categoryIcon } from './icons';
import { formatCents, shortMonth } from './money';
import type {
  Category,
  CategoryTotal,
  DailyTotal,
  NetWorthPoint,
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
  const total = items.reduce((sum, item) => sum + item.amountMinor, 0);
  if (items.length === 0) {
    return <p className="fin-empty">本月还没有数据</p>;
  }
  return (
    <ul className="category-bars">
      {items.map((item) => {
        const share = total > 0 ? (item.amountMinor / total) * 100 : 0;
        const Icon = categoryIcon(
          categories.find((category) => category.id === item.id)?.icon ??
            'more',
        );
        return (
          <li key={item.id}>
            <span className={`category-dot ${tone}`}>
              <Icon size={13} />
            </span>
            <span className="category-name">{item.name}</span>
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
