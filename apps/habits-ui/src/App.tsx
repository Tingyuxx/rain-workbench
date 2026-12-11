import { useEffect, useRef, useState } from 'react';
import { DataView } from './DataView';
import { ManageView } from './ManageView';
import type { HabitSaveDraft } from './HabitEditorDialog';
import { ProgressRing } from './ProgressRing';
import { ReviewView } from './ReviewView';
import { TodayView } from './TodayView';
import { invoke } from './rpc';
import { useHabitsV4 } from './useHabitsV4';
import type {
  HabitGroupV4,
  HabitLogV4,
  HabitTodaySummary,
  HabitV4,
  QuickLogV4,
} from './v4-types';
import { errorMessage, formatDateLabel } from './utils';

type Tab = 'today' | 'review' | 'manage' | 'data';

const TAB_LABELS: Record<Tab, string> = {
  today: '今日',
  review: '回顾',
  manage: '管理',
  data: '数据',
};

interface Toast {
  message: string;
  undo: () => Promise<void>;
}

export default function App() {
  const { state, loading, error, reload, setError } = useHabitsV4();
  const [tab, setTab] = useState<Tab>('today');
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onRejection(event: PromiseRejectionEvent): void {
      setError(errorMessage(event.reason));
    }
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, [setError]);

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

  async function saveHabit(draft: HabitSaveDraft): Promise<void> {
    const previous = draft.id
      ? state?.habits.find((habit) => habit.id === draft.id)
      : null;
    const saved = await invoke<HabitV4>('habits.saveHabit', draft);
    await reload();
    showToast(`已保存「${draft.name}」`, async () => {
      if (previous) {
        await invoke('habits.saveHabit', {
          id: previous.id,
          name: previous.name,
          icon: previous.icon,
          color: previous.color,
          groupId: previous.groupId,
          schedule: previous.schedule,
          goal: previous.goal,
          noteEnabled: previous.noteEnabled,
        });
      } else {
        await invoke('habits.deleteHabit', { id: saved.id });
      }
      await reload();
    });
  }

  async function archiveHabit(habit: HabitV4, archived: boolean): Promise<void> {
    await invoke('habits.archiveHabit', { id: habit.id, archived });
    await reload();
    showToast(archived ? `已停用「${habit.name}」` : `已恢复「${habit.name}」`, async () => {
      await invoke('habits.archiveHabit', { id: habit.id, archived: !archived });
      await reload();
    });
  }

  async function deleteHabit(habit: HabitV4): Promise<void> {
    const removed = await invoke<{ logs: HabitLogV4[] }>('habits.deleteHabit', {
      id: habit.id,
    });
    await reload();
    showToast(`已删除「${habit.name}」`, async () => {
      await invoke('habits.saveHabit', {
        id: habit.id,
        name: habit.name,
        icon: habit.icon,
        color: habit.color,
        groupId: habit.groupId,
        schedule: habit.schedule,
        goal: habit.goal,
        noteEnabled: habit.noteEnabled,
        createdAt: habit.createdAt,
        archivedAt: habit.archivedAt,
        pauses: habit.pauses,
        sort: habit.sort,
      });
      for (const log of removed.logs) {
        await invoke('habits.saveLog', {
          habitId: log.habitId,
          date: log.date,
          value: log.value,
          note: log.note,
          skipped: log.skipped,
        });
      }
      await reload();
    });
  }

  async function saveGroup(input: { id?: string; name: string }): Promise<void> {
    await invoke('habits.saveGroup', input);
    await reload();
  }

  async function deleteGroup(group: HabitGroupV4): Promise<void> {
    const removed = await invoke<{ habits: HabitV4[] }>('habits.deleteGroup', {
      id: group.id,
    });
    await reload();
    showToast(`已删除分组「${group.name}」`, async () => {
      await invoke('habits.saveGroup', { id: group.id, name: group.name });
      for (const habit of removed.habits) {
        await invoke('habits.saveHabit', {
          id: habit.id,
          name: habit.name,
          icon: habit.icon,
          color: habit.color,
          groupId: habit.groupId,
          schedule: habit.schedule,
          goal: habit.goal,
          noteEnabled: habit.noteEnabled,
        });
      }
      await reload();
    });
  }

  async function reorderHabits(ids: string[]): Promise<void> {
    await invoke('habits.reorderHabits', { ids });
    await reload();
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
          {(['today', 'review', 'manage', 'data'] as Tab[]).map((item) => (
            <button
              key={item}
              role="tab"
              aria-selected={tab === item}
              className={tab === item ? 'active' : ''}
              data-testid={`habits-tab-${item}`}
              onClick={() => setTab(item)}
            >
              {TAB_LABELS[item]}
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
        ) : tab === 'review' && state ? (
          <ReviewView today={state.today} />
        ) : tab === 'manage' && state ? (
          <ManageView
            habits={state.habits}
            groups={state.groups}
            onSaveHabit={saveHabit}
            onArchive={archiveHabit}
            onDelete={deleteHabit}
            onSaveGroup={saveGroup}
            onDeleteGroup={deleteGroup}
            onReorder={reorderHabits}
          />
        ) : tab === 'data' ? (
          <DataView
            onImported={async () => {
              await reload();
            }}
          />
        ) : (
          <p className="hv-empty-text">正在加载…</p>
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
