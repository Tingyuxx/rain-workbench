import { useEffect, useMemo, useState } from 'react';
import { HabitCardV4 } from './HabitCardV4';
import { QuickLogPanel } from './QuickLogPanel';
import type { HabitTodaySummary, HabitsTodayState, QuickLogV4 } from './v4-types';

interface TodayViewProps {
  state: HabitsTodayState;
  onLog: (
    habit: HabitTodaySummary,
    value: number,
    note: string,
    skipped?: boolean,
  ) => Promise<void>;
  onRemoveLog: (habit: HabitTodaySummary) => Promise<void>;
  onNote: (habit: HabitTodaySummary, note: string) => Promise<void>;
  onSkip: (habit: HabitTodaySummary) => Promise<void>;
  onQuickAdd: (input: {
    name: string;
    value: number;
    unit: string;
    note: string;
  }) => Promise<void>;
  onQuickRemove: (item: QuickLogV4) => Promise<void>;
}

export function TodayView({
  state,
  onLog,
  onRemoveLog,
  onNote,
  onSkip,
  onQuickAdd,
  onQuickRemove,
}: TodayViewProps) {
  const visible = useMemo(
    () => state.habits.filter((habit) => !habit.archivedAt),
    [state.habits],
  );
  const pending = visible.filter(
    (habit) => habit.todayDue && !habit.todayDone && !habit.todaySkipped,
  );
  const finished = visible.filter(
    (habit) => habit.todayDone || habit.todaySkipped,
  );
  const rest = visible.filter(
    (habit) => !habit.todayDue && !habit.todayDone && !habit.todaySkipped,
  );
  const navigable = [...pending, ...finished];
  const [focusedId, setFocusedId] = useState<string | null>(
    navigable[0]?.id ?? null,
  );

  useEffect(() => {
    if (!navigable.some((habit) => habit.id === focusedId)) {
      setFocusedId(navigable[0]?.id ?? null);
    }
  }, [focusedId, navigable]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'BUTTON' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (navigable.length === 0) return;
      const index = Math.max(
        0,
        navigable.findIndex((habit) => habit.id === focusedId),
      );
      const focusAt = (next: number): void => {
        const habit = navigable[(next + navigable.length) % navigable.length];
        setFocusedId(habit.id);
        requestAnimationFrame(() => {
          document
            .querySelector(`[data-focus-id="${habit.id}"]`)
            ?.scrollIntoView({ block: 'nearest' });
        });
      };
      if (event.key === 'j' || event.key === 'J') {
        event.preventDefault();
        focusAt(index + 1);
        return;
      }
      if (event.key === 'k' || event.key === 'K') {
        event.preventDefault();
        focusAt(index - 1);
        return;
      }
      const focused = navigable.find((habit) => habit.id === focusedId);
      if (!focused || focused.todaySkipped) return;
      if (event.key === ' ' && focused.goal.type === 'check') {
        event.preventDefault();
        void (focused.todayLog
          ? onRemoveLog(focused)
          : onLog(focused, 1, ''));
        return;
      }
      if ((event.key === 's' || event.key === 'S') && state.settings.allowSkip) {
        event.preventDefault();
        void onSkip(focused);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    focusedId,
    navigable,
    onLog,
    onRemoveLog,
    onSkip,
    state.settings.allowSkip,
  ]);

  return (
    <div className="hv-today">
      <QuickLogPanel
        items={state.quickLogs}
        onAdd={onQuickAdd}
        onRemove={onQuickRemove}
      />

      {visible.length === 0 ? (
        <div className="hv-empty" data-testid="habits-empty">
          <strong>还没有习惯</strong>
          <p>去「管理」新建一个，或从模板库挑一个开始。</p>
        </div>
      ) : (
        <>
          <section className="hv-grid" data-testid="habits-pending">
            {pending.map((habit) => (
              <HabitCardV4
                key={habit.id}
                habit={habit}
                focused={habit.id === focusedId}
                onFocus={() => setFocusedId(habit.id)}
                onLog={(value, note, skipped) =>
                  onLog(habit, value, note, skipped)
                }
                onRemove={() => onRemoveLog(habit)}
                onNote={(note) => onNote(habit, note)}
                onSkip={() => onSkip(habit)}
              />
            ))}
          </section>

          {finished.length > 0 && (
            <section className="hv-done" data-testid="habits-finished">
              <h2>已完成 / 已跳过</h2>
              <div className="hv-grid">
                {finished.map((habit) => (
                  <HabitCardV4
                    key={habit.id}
                    habit={habit}
                    focused={habit.id === focusedId}
                    onFocus={() => setFocusedId(habit.id)}
                    onLog={(value, note, skipped) =>
                      onLog(habit, value, note, skipped)
                    }
                    onRemove={() => onRemoveLog(habit)}
                    onNote={(note) => onNote(habit, note)}
                    onSkip={() => onSkip(habit)}
                  />
                ))}
              </div>
            </section>
          )}

          {rest.length > 0 && (
            <p className="hv-rest">
              今天无需打卡：{rest.map((habit) => habit.name).join('、')}
            </p>
          )}
        </>
      )}

      <p className="hv-hint">快捷键：J/K 移动 · Space 完成 · S 跳过</p>
    </div>
  );
}
