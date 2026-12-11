import { useRef, useState } from 'react';
import { ProgressRing } from './ProgressRing';
import { TodayView } from './TodayView';
import { invoke } from './rpc';
import { useHabitsV4 } from './useHabitsV4';
import type { HabitTodaySummary, QuickLogV4 } from './v4-types';
import { errorMessage, formatDateLabel } from './utils';

type Tab = 'today' | 'review' | 'manage';

interface Toast {
  message: string;
  undo: () => Promise<void>;
}

export default function App() {
  const { state, loading, error, reload, setError } = useHabitsV4();
  const [tab, setTab] = useState<Tab>('today');
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showToast(message: string, undo: () => Promise<void>): void {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, undo });
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }

  async function runUndo(): Promise<void> {
    if (!toast) return;
    const action = toast.undo;
    setToast(null);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    try {
      await action();
    } catch (undoError) {
      setError(errorMessage(undoError));
    }
  }

  async function saveLog(
    habit: HabitTodaySummary,
    value: number,
    note: string,
    skipped = false,
  ): Promise<void> {
    if (!state) return;
    const previous = habit.todayLog;
    await invoke('habits.saveLog', {
      habitId: habit.id,
      date: state.today,
      value,
      note,
      skipped,
    });
    await reload();
    showToast(
      skipped ? `已跳过「${habit.name}」` : `已记录「${habit.name}」`,
      async () => {
        if (previous) {
          await invoke('habits.saveLog', {
            habitId: previous.habitId,
            date: previous.date,
            value: previous.value,
            note: previous.note,
            skipped: previous.skipped,
          });
        } else {
          await invoke('habits.removeLog', {
            habitId: habit.id,
            date: state.today,
          });
        }
        await reload();
      },
    );
  }

  async function removeLog(habit: HabitTodaySummary): Promise<void> {
    if (!state) return;
    const previous = habit.todayLog;
    await invoke('habits.removeLog', {
      habitId: habit.id,
      date: state.today,
    });
    await reload();
    if (previous) {
      showToast(`已撤销「${habit.name}」`, async () => {
        await invoke('habits.saveLog', {
          habitId: previous.habitId,
          date: previous.date,
          value: previous.value,
          note: previous.note,
          skipped: previous.skipped,
        });
        await reload();
      });
    }
  }

  async function saveQuick(input: {
    name: string;
    value: number;
    unit: string;
    note: string;
  }): Promise<void> {
    if (!state) return;
    const quick = await invoke<QuickLogV4>('habits.saveQuick', {
      date: state.today,
      ...input,
    });
    await reload();
    showToast(`已记录「${input.name}」`, async () => {
      await invoke('habits.removeQuick', { id: quick.id });
      await reload();
    });
  }

  async function removeQuick(item: QuickLogV4): Promise<void> {
    await invoke('habits.removeQuick', { id: item.id });
    await reload();
    showToast(`已删除「${item.name}」`, async () => {
      await invoke('habits.saveQuick', item);
      await reload();
    });
  }

  const visibleHabits = state?.habits.filter((habit) => !habit.archivedAt) ?? [];
  const due = visibleHabits.filter((habit) => habit.todayDue);
  const done = due.filter((habit) => habit.todayDone || habit.todaySkipped);

  return (
    <div className="habits-app hv-app" data-testid="habits-app">
      <header className="hv-header">
        <div className="hv-heading">
          <strong>{state ? formatDateLabel(state.today) : '打卡'}</strong>
          <small>
            {loading
              ? '正在加载…'
              : due.length === 0
                ? '今天没有需要打卡的项'
                : `今天还有 ${due.length - done.length} 项`}
          </small>
        </div>

        <div className="hv-tabs" role="tablist">
          {(['today', 'review', 'manage'] as Tab[]).map((item) => (
            <button
              key={item}
              role="tab"
              aria-selected={tab === item}
              className={tab === item ? 'active' : ''}
              data-testid={`habits-tab-${item}`}
              onClick={() => setTab(item)}
            >
              {item === 'today' ? '今日' : item === 'review' ? '回顾' : '管理'}
            </button>
          ))}
        </div>

        <ProgressRing
          value={done.length}
          max={due.length}
          size={62}
          stroke={7}
          label={`${done.length}/${due.length}`}
        />
      </header>

      {error && <p className="hv-error">{error}</p>}

      <main className="hv-main">
        {tab === 'today' ? (
          loading || !state ? (
            <p className="hv-empty-text">正在加载…</p>
          ) : (
            <TodayView
              state={state}
              onLog={saveLog}
              onRemoveLog={removeLog}
              onNote={(habit, note) =>
                saveLog(habit, habit.todayValue, note, habit.todaySkipped)
              }
              onSkip={(habit) =>
                saveLog(habit, 0, habit.todayLog?.note ?? '', true)
              }
              onQuickAdd={saveQuick}
              onQuickRemove={removeQuick}
            />
          )
        ) : (
          <div className="hv-placeholder" data-testid={`habits-${tab}-placeholder`}>
            <strong>{tab === 'review' ? '回顾' : '管理'}</strong>
            <p>
              {tab === 'review'
                ? '月历、年度热力图与统计将在批次 4 完成。'
                : '习惯编辑、分组、模板与排序将在批次 3 完成。'}
            </p>
          </div>
        )}
      </main>

      {toast && (
        <div className="hv-toast" data-testid="habits-toast">
          <span>{toast.message}</span>
          <button data-testid="habits-toast-undo" onClick={() => void runUndo()}>
            撤销
          </button>
        </div>
      )}
    </div>
  );
}
