import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckInDialog } from './CheckInDialog';
import { FreeCheckIn } from './FreeCheckIn';
import { HabitCard } from './HabitCard';
import { MonthView } from './MonthView';
import { ProgressRing } from './ProgressRing';
import { invoke } from './rpc';
import type { HabitRecord, HabitState, MonthReport } from './types';
import {
  currentMonthKey,
  errorMessage,
  formatDateLabel,
  isHabitPaused,
  recordKey,
  shiftMonth,
  toDateKey,
} from './utils';

type Tab = 'today' | 'month';

export default function App() {
  const [state, setState] = useState<HabitState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('today');
  const [month, setMonth] = useState(currentMonthKey(toDateKey(new Date())));
  const [report, setReport] = useState<MonthReport | null>(null);
  const [monthLoading, setMonthLoading] = useState(false);
  const [checkIn, setCheckIn] = useState<{
    habitId: string;
    date: string;
  } | null>(null);

  const stateSeq = useRef(0);
  const monthSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = stateSeq.current + 1;
    stateSeq.current = seq;
    try {
      const next = await invoke<HabitState>('habits.state');
      if (seq !== stateSeq.current) return;
      setState(
        next ?? {
          habits: [],
          records: [],
          freeRecords: [],
          customHabits: [],
          today: '',
        },
      );
      setError('');
    } catch (loadError) {
      if (seq !== stateSeq.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (seq === stateSeq.current) setLoading(false);
    }
  }, []);

  const loadMonth = useCallback(async (key: string) => {
    const seq = monthSeq.current + 1;
    monthSeq.current = seq;
    setMonthLoading(true);
    try {
      const next = await invoke<MonthReport>('habits.month', { month: key });
      if (seq !== monthSeq.current) return;
      setReport(next ?? null);
      setError('');
    } catch (loadError) {
      if (seq !== monthSeq.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (seq === monthSeq.current) setMonthLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab === 'month') void loadMonth(month);
  }, [tab, month, loadMonth]);

  // 跨过午夜后自动刷新，避免继续给昨天打卡
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (state && state.today !== toDateKey(new Date())) {
        void load();
        if (tab === 'month') void loadMonth(month);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [state, tab, month, load, loadMonth]);

  const refreshAll = useCallback(async () => {
    await load();
    if (tab === 'month') await loadMonth(month);
  }, [load, loadMonth, tab, month]);

  const records = useMemo(() => {
    const map = new Map<string, HabitRecord>();
    for (const record of state?.records ?? []) {
      map.set(recordKey(record.habitId, record.date), record);
    }
    return map;
  }, [state]);

  const today = state?.today || toDateKey(new Date());
  const habits = state?.habits ?? [];
  const freeRecords = state?.freeRecords ?? [];
  const customHabits = state?.customHabits ?? [];
  const due = habits.filter((habit) => habit.todayDue);
  const doneCount = due.filter((habit) => habit.todayDone).length;
  const pending = due.filter((habit) => !habit.todayDone);
  const completed = due.filter((habit) => habit.todayDone);
  const visibleHabits = habits.filter((habit) => !isHabitPaused(habit));
  const rest = visibleHabits.filter(
    (habit) => !habit.todayDue && habit.since <= today,
  );
  const checkInHabit = checkIn
    ? habits.find((habit) => habit.id === checkIn.habitId)
    : undefined;
  const checkInRecord = checkIn
    ? records.get(recordKey(checkIn.habitId, checkIn.date))
    : undefined;

  return (
    <div className="habits-app" data-testid="habits-app">
      <header className="habits-header">
        <div className="habits-heading">
          <strong>{formatDateLabel(today)}</strong>
          <small>
            {due.length === 0
              ? '今天没有需要打卡的项'
              : `今天还有 ${due.length - doneCount} 项`}
          </small>
        </div>

        <div className="habits-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === 'today'}
            className={tab === 'today' ? 'active' : ''}
            data-testid="habits-tab-today"
            onClick={() => setTab('today')}
          >
            今日
          </button>
          <button
            role="tab"
            aria-selected={tab === 'month'}
            className={tab === 'month' ? 'active' : ''}
            data-testid="habits-tab-month"
            onClick={() => setTab('month')}
          >
            月报
          </button>
        </div>

        <ProgressRing
          value={doneCount}
          max={due.length}
          size={64}
          stroke={7}
          label={`${doneCount}/${due.length}`}
        />
      </header>

      {error && <p className="habits-error">{error}</p>}

      {tab === 'today' ? (
        <div className="habits-today">
          {loading ? (
            <p className="habits-empty">正在加载…</p>
          ) : (
            <>
              <FreeCheckIn
                today={today}
                records={freeRecords}
                customHabits={customHabits}
                onChanged={refreshAll}
              />

              {visibleHabits.length === 0 ? (
                <div className="habits-empty-card">
                  <strong>还没有固定打卡项</strong>
                  <p>日常习惯可以告诉开发内置；临时项目直接用上面的自由打卡。</p>
                </div>
              ) : (
                <>
                  <section className="habits-grid">
                    {pending.map((habit) => (
                      <HabitCard
                        key={habit.id}
                        habit={habit}
                        records={records}
                        today={today}
                        onChanged={refreshAll}
                        onPickDate={(habitId, date) =>
                          setCheckIn({ habitId, date })
                        }
                      />
                    ))}
                  </section>

                  {completed.length > 0 && (
                    <section className="habits-done">
                      <h2>已完成</h2>
                      <div className="habits-grid">
                        {completed.map((habit) => (
                          <HabitCard
                            key={habit.id}
                            habit={habit}
                            records={records}
                            today={today}
                            onChanged={refreshAll}
                            onPickDate={(habitId, date) =>
                              setCheckIn({ habitId, date })
                            }
                          />
                        ))}
                      </div>
                    </section>
                  )}

                  {rest.length > 0 && (
                    <p className="habits-rest">
                      今天休息：{rest.map((habit) => habit.name).join('、')}
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <MonthView
          month={month}
          report={report}
          freeRecords={report?.freeRecords ?? []}
          loading={monthLoading}
          canGoNext={month < currentMonthKey(today)}
          onShiftMonth={(delta) => {
            const next = shiftMonth(month, delta);
            if (next <= currentMonthKey(today)) setMonth(next);
          }}
          onPickDate={(habitId, date) => setCheckIn({ habitId, date })}
        />
      )}

      {checkIn && checkInHabit && (
        <CheckInDialog
          habit={checkInHabit}
          date={checkIn.date}
          record={checkInRecord}
          onClose={() => setCheckIn(null)}
          onSaved={refreshAll}
        />
      )}
    </div>
  );
}
