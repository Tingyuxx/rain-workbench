import type { CSSProperties } from 'react';
import type { MonthDayCell } from './types';
import { weekdayOf } from './utils';

interface MonthCalendarProps {
  days: MonthDayCell[];
  accent: string;
  onPick: (date: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export function MonthCalendar({ days, accent, onPick }: MonthCalendarProps) {
  if (days.length === 0) return null;
  const offset = (weekdayOf(days[0].date) + 6) % 7;

  return (
    <div
      className="month-calendar"
      style={{ '--habit-accent': accent } as CSSProperties}
    >
      {WEEKDAYS.map((day) => (
        <span key={day} className="month-weekday">
          {day}
        </span>
      ))}
      {Array.from({ length: offset }, (_, index) => (
        <span key={`blank-${index}`} className="month-cell blank" />
      ))}
      {days.map((cell) => {
        const state = cell.future
          ? 'future'
          : cell.completed
            ? 'completed'
            : cell.due
              ? 'missed'
              : 'idle';
        return (
          <button
            key={cell.date}
            type="button"
            className={`month-cell ${state}`}
            data-testid={`month-cell-${cell.date}`}
            title={`${cell.date}${
              cell.completed ? ' 已完成' : cell.due ? ' 未完成' : ''
            }`}
            disabled={cell.future}
            onClick={() => onPick(cell.date)}
          >
            {Number(cell.date.slice(8, 10))}
          </button>
        );
      })}
    </div>
  );
}
