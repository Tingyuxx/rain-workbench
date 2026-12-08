import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckInDialog } from './CheckInDialog';
import { HabitDialog } from './HabitDialog';
import { HabitRow } from './HabitRow';
import { invoke } from './rpc';
import type { HabitRecord, HabitState, HabitView } from './types';
import { errorMessage, formatDateLabel, recordKey, toDateKey } from './utils';

export default function App() {
  const [state, setState] = useState<HabitState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [habitDialog, setHabitDialog] = useState<{
    habit: HabitView | null;
  } | null>(null);
  const [checkIn, setCheckIn] = useState<{
    habitId: string;
    date: string;
  } | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  // 只采纳最后一次请求的结果，避免旧响应覆盖新状态
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = loadSeq.current + 1;
    loadSeq.current = seq;
    try {
      const next = await invoke<HabitState>('habits.state');
      if (seq !== loadSeq.current) return;
      setState(next ?? { habits: [], records: [], today: '' });
      setError('');
    } catch (loadError) {
      if (seq !== loadSeq.current) return;
      setError(errorMessage(loadError));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 跨过午夜后自动刷新，避免继续给昨天打卡
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (state && state.today !== toDateKey(new Date())) {
        void load();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [state, load]);

  const records = useMemo(() => {
    const map = new Map<string, HabitRecord>();
    for (const record of state?.records ?? []) {
      map.set(recordKey(record.habitId, record.date), record);
    }
    return map;
  }, [state]);

  const today = state?.today || toDateKey(new Date());
  const habits = state?.habits ?? [];
  const active = habits.filter((habit) => !habit.archived);
  const archived = habits.filter((habit) => habit.archived);
  const due = active.filter((habit) => habit.todayDue);
  const done = due.filter((habit) => habit.todayDone);

  async function restoreHabit(id: string): Promise<void> {
    try {
      await invoke('habits.setHabitStatus', { id, archived: false });
      await load();
    } catch (restoreError) {
      setError(errorMessage(restoreError));
    }
  }

  async function removeHabit(id: string): Promise<void> {
    try {
      await invoke('habits.deleteHabit', { id });
      await load();
    } catch (removeError) {
      setError(errorMessage(removeError));
    }
  }

  const checkInTarget = checkIn
    ? habits.find((habit) => habit.id === checkIn.habitId)
    : undefined;

  return (
    <div className="habits-app" data-testid="habits-app">
      <header className="habits-toolbar">
        <div className="habits-date">
          <strong>{formatDateLabel(today)}</strong>
          <small>
            应打卡 {due.length} 项 · 已完成 {done.length} 项
          </small>
        </div>
        <button
          className="habits-primary"
          data-testid="habits-add"
          onClick={() => setHabitDialog({ habit: null })}
        >
          + 打卡项
        </button>
        <button
          data-testid="habits-show-archived"
          onClick={() => setShowArchived((current) => !current)}
        >
          {showArchived ? '隐藏归档' : `归档 ${archived.length}`}
        </button>
      </header>

      {error && <p className="habits-error">{error}</p>}

      {loading ? (
        <p className="habits-empty">正在加载…</p>
      ) : (
        <div className="habits-scroll">
          {active.length === 0 && (
            <p className="habits-empty">
              还没有打卡项，点右上角「+ 打卡项」添加一个。
            </p>
          )}

          {active.length > 0 && (
            <section className="habits-section">
              <h2>我的打卡</h2>
              {active.map((habit) => (
                <HabitRow
                  key={habit.id}
                  habit={habit}
                  records={records}
                  today={today}
                  onChanged={load}
                  onEdit={() => setHabitDialog({ habit })}
                  onCheckInDate={(date) =>
                    setCheckIn({ habitId: habit.id, date })
                  }
                />
              ))}
            </section>
          )}

          {showArchived && archived.length > 0 && (
            <section className="habits-section">
              <h2>已归档</h2>
              {archived.map((habit) => (
                <div
                  key={habit.id}
                  className="habit-archived-row"
                  data-testid={`habit-archived-${habit.id}`}
                >
                  <span>{habit.name}</span>
                  <button onClick={() => void restoreHabit(habit.id)}>
                    恢复
                  </button>
                  <button
                    className="habits-danger"
                    onClick={() => void removeHabit(habit.id)}
                  >
                    删除
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}

      {habitDialog && (
        <HabitDialog
          habit={habitDialog.habit}
          onClose={() => setHabitDialog(null)}
          onSaved={() => void load()}
        />
      )}

      {checkIn && checkInTarget && (
        <CheckInDialog
          habit={checkInTarget}
          date={checkIn.date}
          record={records.get(recordKey(checkIn.habitId, checkIn.date))}
          onClose={() => setCheckIn(null)}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}
