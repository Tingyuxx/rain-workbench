import type { CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { habitIcon } from './icons';
import { MonthCalendar } from './MonthCalendar';
import type { FreeRecord, MonthReport } from './types';
import { formatDateLabel, monthLabel, percentText } from './utils';

interface MonthViewProps {
  month: string;
  report: MonthReport | null;
  freeRecords: FreeRecord[];
  loading: boolean;
  canGoNext: boolean;
  onShiftMonth: (delta: number) => void;
  onPickDate: (habitId: string, date: string) => void;
}

export function MonthView({
  month,
  report,
  freeRecords,
  loading,
  canGoNext,
  onShiftMonth,
  onPickDate,
}: MonthViewProps) {
  const freeByDate = new Map<string, FreeRecord[]>();
  for (const record of freeRecords) {
    const list = freeByDate.get(record.date) ?? [];
    list.push(record);
    freeByDate.set(record.date, list);
  }
  const freeDates = [...freeByDate.keys()].sort().reverse();

  return (
    <div className="month-view">
      <div className="month-switch">
        <button
          aria-label="上个月"
          data-testid="month-prev"
          onClick={() => onShiftMonth(-1)}
        >
          <ChevronLeft size={16} />
        </button>
        <strong>{monthLabel(month)}</strong>
        <button
          aria-label="下个月"
          data-testid="month-next"
          onClick={() => onShiftMonth(1)}
          disabled={!canGoNext}
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {loading || !report ? (
        <p className="habits-empty">正在加载…</p>
      ) : (
        <div className="month-scroll">
          <section className="month-summary">
            <div className="month-rate">
              <strong>{percentText(report.overall.rate)}</strong>
              <small>本月完成率</small>
            </div>
            <div className="month-rate">
              <strong>
                {report.overall.done} / {report.overall.due}
              </strong>
              <small>完成 / 应完成</small>
            </div>
            <div className="month-rate">
              <strong>{report.overall.avg.toFixed(1)}</strong>
              <small>日均完成</small>
            </div>
          </section>

          <section className="month-trend" aria-label="每日完成趋势">
            {report.daily.map((day) => (
              <span
                key={day.date}
                className={`trend-bar${day.future ? ' future' : ''}`}
                title={`${day.date}：${day.done} / ${day.due}`}
              >
                <span
                  className="trend-fill"
                  style={{
                    height:
                      day.due > 0
                        ? `${Math.round((day.done / day.due) * 100)}%`
                        : '0%',
                  }}
                />
              </span>
            ))}
          </section>

          {report.habits.length === 0 && freeDates.length === 0 && (
            <p className="habits-empty">
              本月还没有打卡记录；日常习惯可以内置，临时项目用自由打卡。
            </p>
          )}

          {report.habits.map((habit) => {
            const Icon = habitIcon(habit.icon);
            return (
              <section
                key={habit.id}
                className="month-habit"
                data-testid={`month-habit-${habit.id}`}
              >
                <header>
                  <span
                    className="habit-icon"
                    style={{ '--habit-accent': habit.accent } as CSSProperties}
                  >
                    <Icon size={16} />
                  </span>
                  <strong>{habit.name}</strong>
                  <span className="month-habit-rate">
                    {percentText(habit.rate)}
                  </span>
                  <small>
                    {habit.done} / {habit.due}{' '}
                    {habit.unit === 'week' ? '周' : '天'} · 连续{' '}
                    {habit.streak} {habit.streakUnit === 'week' ? '周' : '天'}
                  </small>
                </header>
                <MonthCalendar
                  days={habit.days}
                  accent={habit.accent}
                  onPick={(date) => onPickDate(habit.id, date)}
                />
              </section>
            );
          })}

          {freeDates.length > 0 && (
            <section className="month-free" data-testid="month-free">
              <header>
                <strong>自由记录</strong>
                <small>{freeRecords.length} 项</small>
              </header>
              <ul>
                {freeDates.map((date) => (
                  <li key={date}>
                    <strong>{formatDateLabel(date)}</strong>
                    <span>
                      {(freeByDate.get(date) ?? [])
                        .map(
                          (record) =>
                            `${record.name} ${record.value} ${record.unit}` +
                            (record.note ? `（${record.note}）` : ''),
                        )
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
