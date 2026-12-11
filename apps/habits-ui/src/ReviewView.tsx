import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { habitIcon } from './icons';
import { invoke } from './rpc';
import type {
  HabitMonthReport,
  HabitsMonthState,
  HabitsYearState,
  MonthDayTrend,
} from './v4-types';
import { errorMessage } from './utils';

interface ReviewViewProps {
  today: string;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function mondayIndex(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  return (new Date(year, month - 1, day).getDay() + 6) % 7;
}

function percent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

function trendLevel(day: MonthDayTrend): string {
  if (day.future || day.due === 0) return 'empty';
  const ratio = day.done / day.due;
  if (ratio >= 1) return 'full';
  if (ratio > 0) return 'partial';
  return 'miss';
}

function MonthGrid({ daily }: { daily: MonthDayTrend[] }) {
  const blanks = daily.length > 0 ? mondayIndex(daily[0].date) : 0;
  return (
    <div className="hv-review-calendar" data-testid="habits-month-calendar">
      {WEEKDAYS.map((label) => (
        <span key={label} className="hv-cal-weekday">
          {label}
        </span>
      ))}
      {Array.from({ length: blanks }, (_, index) => (
        <span key={`blank-${index}`} className="hv-cal-blank" />
      ))}
      {daily.map((day) => (
        <span
          key={day.date}
          className={`hv-cal-day hv-cal-${trendLevel(day)}`}
          data-testid={`habits-day-${day.date}`}
          title={`${day.date} 完成 ${day.done}/${day.due}`}
        >
          <span>{Number(day.date.slice(8))}</span>
          {day.due > 0 && !day.future && (
            <small>
              {day.done}/{day.due}
            </small>
          )}
        </span>
      ))}
    </div>
  );
}

function HabitMonthGrid({ report }: { report: HabitMonthReport }) {
  const blanks = report.days.length > 0 ? mondayIndex(report.days[0].date) : 0;
  return (
    <div
      className="hv-habit-month"
      data-testid={`habits-report-grid-${report.id}`}
    >
      {Array.from({ length: blanks }, (_, index) => (
        <span key={`blank-${index}`} className="hv-habit-day blank" />
      ))}
      {report.days.map((day) => {
        const level = day.future
          ? 'future'
          : day.skipped
            ? 'skipped'
            : day.completed
              ? 'done'
              : report.unit === 'day' && day.due
                ? 'miss'
                : 'idle';
        return (
          <span
            key={day.date}
            className={`hv-habit-day ${level}`}
            title={`${day.date}${day.completed ? ' 已完成' : day.skipped ? ' 已跳过' : day.due ? ' 未完成' : ''}`}
          >
            {Number(day.date.slice(8))}
          </span>
        );
      })}
    </div>
  );
}

export function ReviewView({ today }: ReviewViewProps) {
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));
  const [month, setMonth] = useState(currentMonth);
  const [monthState, setMonthState] = useState<HabitsMonthState | null>(null);
  const [year, setYear] = useState(currentYear);
  const [yearState, setYearState] = useState<HabitsYearState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMonthState(null);
    invoke<HabitsMonthState>('habits.month', { month })
      .then((next) => {
        if (cancelled) return;
        setMonthState(next);
        setError('');
      })
      .catch((loadError) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  useEffect(() => {
    let cancelled = false;
    setYearState(null);
    invoke<HabitsYearState>('habits.year', { year })
      .then((next) => {
        if (!cancelled) setYearState(next);
      })
      .catch((loadError) => {
        if (!cancelled) setError(errorMessage(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [year]);

  const yearBlanks = mondayIndex(`${year}-01-01`);

  return (
    <div className="hv-review" data-testid="habits-review">
      {error && <p className="hv-error">{error}</p>}

      <section className="hv-review-section">
        <header className="hv-review-nav">
          <button
            aria-label="上个月"
            data-testid="habits-month-prev"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={15} />
          </button>
          <strong data-testid="habits-month-label">
            {month.slice(0, 4)} 年 {Number(month.slice(5))} 月
          </strong>
          <button
            aria-label="下个月"
            data-testid="habits-month-next"
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={15} />
          </button>
          {month !== currentMonth && (
            <button
              className="hv-review-today"
              onClick={() => setMonth(currentMonth)}
            >
              回到本月
            </button>
          )}
        </header>

        {loading && !monthState ? (
          <p className="hv-empty-text">正在统计…</p>
        ) : monthState ? (
          <>
            <div className="hv-review-stats" data-testid="habits-month-overall">
              <div>
                <strong>{percent(monthState.overall.rate)}</strong>
                <small>完成率</small>
              </div>
              <div>
                <strong>
                  {monthState.overall.done}/{monthState.overall.due}
                </strong>
                <small>完成 / 应完成</small>
              </div>
              <div>
                <strong>{monthState.overall.avg.toFixed(1)}</strong>
                <small>日均完成</small>
              </div>
            </div>

            <MonthGrid daily={monthState.daily} />

            <div className="hv-habit-reports">
              {monthState.habits.map((report) => {
                const Icon = habitIcon(report.icon);
                const open = selected === report.id;
                return (
                  <div
                    key={report.id}
                    className={open ? 'hv-habit-report open' : 'hv-habit-report'}
                  >
                    <button
                      className="hv-report-row"
                      data-testid={`habits-report-${report.id}`}
                      onClick={() => setSelected(open ? null : report.id)}
                    >
                      <span
                        className="hv-icon"
                        style={{ color: report.color }}
                      >
                        <Icon size={16} />
                      </span>
                      <span className="hv-report-info">
                        <strong>{report.name}</strong>
                        <small>
                          {report.unit === 'week' ? '按周统计' : '按天统计'} ·
                          连续 {report.streak}
                          {report.streakUnit === 'week' ? ' 周' : ' 天'}
                        </small>
                      </span>
                      <span className="hv-report-rate">{percent(report.rate)}</span>
                    </button>
                    {open && <HabitMonthGrid report={report} />}
                  </div>
                );
              })}
              {monthState.habits.length === 0 && (
                <p className="hv-empty-text">还没有习惯。</p>
              )}
            </div>
          </>
        ) : null}
      </section>

      <section className="hv-review-section">
        <header className="hv-review-nav">
          <button
            aria-label="上一年"
            data-testid="habits-year-prev"
            onClick={() => setYear((value) => value - 1)}
          >
            <ChevronLeft size={15} />
          </button>
          <strong data-testid="habits-year-label">{year} 年</strong>
          <button
            aria-label="下一年"
            data-testid="habits-year-next"
            onClick={() => setYear((value) => value + 1)}
          >
            <ChevronRight size={15} />
          </button>
        </header>

        {yearState ? (
          <>
            <div className="hv-review-stats" data-testid="habits-year-overall">
              <div>
                <strong>{percent(yearState.rate)}</strong>
                <small>完成率</small>
              </div>
              <div>
                <strong>
                  {yearState.totalDone}/{yearState.totalDue}
                </strong>
                <small>完成 / 应完成</small>
              </div>
              <div>
                <strong>{yearState.perfectDays}</strong>
                <small>全勤天数</small>
              </div>
            </div>
            <div
              className="hv-year-grid"
              data-testid="habits-year-heatmap"
              title="每日完成情况"
            >
              {Array.from({ length: yearBlanks }, (_, index) => (
                <span key={`blank-${index}`} className="hv-year-cell blank" />
              ))}
              {yearState.days.map((day) => {
                const ratio =
                  day.future || day.due === 0 ? null : day.done / day.due;
                const level = day.future
                  ? 'future'
                  : ratio === null
                    ? 'empty'
                    : ratio >= 1
                      ? 'l4'
                      : ratio >= 0.67
                        ? 'l3'
                        : ratio >= 0.34
                          ? 'l2'
                          : ratio > 0
                            ? 'l1'
                            : 'l0';
                return (
                  <span
                    key={day.date}
                    className={`hv-year-cell ${level}`}
                    title={`${day.date} 完成 ${day.done}/${day.due}`}
                  />
                );
              })}
            </div>
          </>
        ) : (
          <p className="hv-empty-text">正在统计…</p>
        )}
      </section>
    </div>
  );
}
