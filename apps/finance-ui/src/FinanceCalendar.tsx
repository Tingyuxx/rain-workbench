import { formatCents, weekdayOf } from './money';
import type { DailyTotal } from './types';

interface FinanceCalendarProps {
  daily: DailyTotal[];
  selected: string;
  onPick: (date: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export function FinanceCalendar({
  daily,
  selected,
  onPick,
}: FinanceCalendarProps) {
  if (daily.length === 0) return null;
  const offset = (weekdayOf(daily[0].date) + 6) % 7;
  return (
    <div className="fin-calendar">
      {WEEKDAYS.map((day) => (
        <span key={day} className="fin-weekday">
          {day}
        </span>
      ))}
      {Array.from({ length: offset }, (_, index) => (
        <span key={`blank-${index}`} className="fin-day blank" />
      ))}
      {daily.map((day) => (
        <button
          key={day.date}
          className={`fin-day${day.future ? ' future' : ''}${
            selected === day.date ? ' selected' : ''
          }`}
          data-testid={`finance-day-${day.date}`}
          onClick={() => onPick(day.date)}
          disabled={day.future}
        >
          <span className="fin-day-number">
            {Number(day.date.slice(8, 10))}
          </span>
          {day.expenseMinor > 0 && (
            <small className="expense">-{formatCents(day.expenseMinor)}</small>
          )}
          {day.incomeMinor > 0 && (
            <small className="income">+{formatCents(day.incomeMinor)}</small>
          )}
        </button>
      ))}
    </div>
  );
}
