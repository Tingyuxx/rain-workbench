import { useRef, useState } from 'react';
import { invoke } from './rpc';
import { Heatmap } from './Heatmap';
import type { HabitRecord, HabitView } from './types';
import {
  errorMessage,
  frequencyLabel,
  recordKey,
  targetLabel,
} from './utils';

interface HabitRowProps {
  habit: HabitView;
  records: Map<string, HabitRecord>;
  today: string;
  onChanged: () => Promise<void> | void;
  onEdit: () => void;
  onCheckInDate: (date: string) => void;
}

export function HabitRow({
  habit,
  records,
  today,
  onChanged,
  onEdit,
  onCheckInDate,
}: HabitRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  // 用 ref 拦住同一帧内的连点，避免用旧的 todayValue 重复提交
  const busyRef = useRef(false);

  const todayRecord = records.get(recordKey(habit.id, today));
  const todayChecked = (todayRecord?.value ?? 0) > 0;

  const target =
    habit.target.type === 'check'
      ? 1
      : habit.target.type === 'count'
        ? habit.target.amount
        : habit.target.minutes;
  const isCount = habit.target.type === 'count';
  const isDuration = habit.target.type === 'duration';

  async function run(task: () => Promise<unknown>): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
      // 等新状态回填后再解除忙碌，连点才不会重复累加
      await onChanged();
    } catch (runError) {
      setError(errorMessage(runError));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function checkIn(value: number): void {
    void run(() =>
      invoke('habits.checkIn', { habitId: habit.id, date: today, value }),
    );
  }

  function uncheck(): void {
    void run(() =>
      invoke('habits.uncheck', { habitId: habit.id, date: today }),
    );
  }

  function setStatus(input: { paused?: boolean; archived?: boolean }): void {
    void run(() =>
      invoke('habits.setHabitStatus', { id: habit.id, ...input }),
    );
  }

  function remove(): void {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    void run(() => invoke('habits.deleteHabit', { id: habit.id }));
  }

  const progressText =
    habit.target.type === 'count'
      ? `今日 ${habit.todayValue} / ${target} ${habit.target.unit}`
      : habit.target.type === 'duration'
        ? `今日 ${habit.todayValue} / ${target} 分钟`
        : habit.todayDone
          ? '今日已完成'
          : '今日未完成';

  return (
    <article
      className={`habit-row${habit.todayDone ? ' done' : ''}${
        habit.paused ? ' paused' : ''
      }`}
      data-testid={`habit-row-${habit.id}`}
    >
      <div className="habit-main">
        <div className="habit-title">
          <strong>{habit.name}</strong>
          <small>
            {frequencyLabel(habit)} · {targetLabel(habit)}
          </small>
        </div>

        <div className="habit-progress">
          <span className="habit-streak">
            连续 {habit.streak} {habit.streakUnit === 'week' ? '周' : '天'}
          </span>
          {habit.paused ? (
            <span className="habit-hint">已暂停</span>
          ) : habit.frequency.type === 'weekly' ? (
            <span className="habit-today">
              本周 {habit.weekValue} / {habit.frequency.times} 次
            </span>
          ) : habit.todayDue ? (
            <span className="habit-today">{progressText}</span>
          ) : (
            <span className="habit-hint">今天不需要打卡</span>
          )}
        </div>

        <div className="habit-actions">
          {habit.todayDue && habit.target.type === 'check' && (
            <button
              className={habit.todayDone ? '' : 'habits-primary'}
              data-testid={`habit-toggle-${habit.id}`}
              onClick={() => (todayChecked ? uncheck() : checkIn(1))}
              disabled={busy}
            >
              {todayChecked ? '撤销' : '打卡'}
            </button>
          )}

          {habit.todayDue && isCount && (
            <>
              <button
                data-testid={`habit-plus-${habit.id}`}
                onClick={() => checkIn(habit.todayValue + 1)}
                disabled={busy}
              >
                +1
              </button>
              <button
                className={habit.todayDone ? '' : 'habits-primary'}
                onClick={() => checkIn(target)}
                disabled={busy || habit.todayDone}
              >
                达标
              </button>
              {habit.todayValue > 0 && (
                <button onClick={uncheck} disabled={busy}>
                  撤销
                </button>
              )}
            </>
          )}

          {habit.todayDue && isDuration && (
            <>
              <button
                data-testid={`habit-plus-${habit.id}`}
                onClick={() => checkIn(habit.todayValue + 10)}
                disabled={busy}
              >
                +10 分钟
              </button>
              <button
                className={habit.todayDone ? '' : 'habits-primary'}
                onClick={() => checkIn(target)}
                disabled={busy || habit.todayDone}
              >
                达标
              </button>
              {habit.todayValue > 0 && (
                <button onClick={uncheck} disabled={busy}>
                  撤销
                </button>
              )}
            </>
          )}

          <button
            data-testid={`habit-history-${habit.id}`}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? '收起历史' : '历史'}
          </button>
          <button onClick={onEdit}>编辑</button>
          <button
            data-testid={`habit-pause-${habit.id}`}
            onClick={() => setStatus({ paused: !habit.paused })}
            disabled={busy}
          >
            {habit.paused ? '恢复' : '暂停'}
          </button>
          <button
            data-testid={`habit-archive-${habit.id}`}
            onClick={() => setStatus({ archived: true })}
            disabled={busy}
          >
            归档
          </button>
          <button
            className="habits-danger"
            data-testid={`habit-delete-${habit.id}`}
            onClick={remove}
            disabled={busy}
          >
            {confirmDelete ? '确认删除' : '删除'}
          </button>
        </div>
      </div>

      {expanded && (
        <Heatmap
          habit={habit}
          records={records}
          today={today}
          onPick={onCheckInDate}
        />
      )}

      {error && <p className="habits-error">{error}</p>}
    </article>
  );
}
