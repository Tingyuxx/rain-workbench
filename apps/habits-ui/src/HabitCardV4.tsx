import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Plus, RotateCcw } from 'lucide-react';
import { habitIcon } from './icons';
import { ValueDialog } from './ValueDialog';
import { goalLabel, progressText, scheduleLabel } from './v4-format';
import type { HabitTodaySummary } from './v4-types';
import { errorMessage } from './utils';

interface HabitCardV4Props {
  habit: HabitTodaySummary;
  focused: boolean;
  onFocus: () => void;
  onLog: (value: number, note: string, skipped?: boolean) => Promise<void>;
  onRemove: () => Promise<void>;
  onNote: (note: string) => Promise<void>;
  onSkip: () => Promise<void>;
}

export function HabitCardV4({
  habit,
  focused,
  onFocus,
  onLog,
  onRemove,
  onNote,
  onSkip,
}: HabitCardV4Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [note, setNote] = useState(habit.todayLog?.note ?? '');
  const noteFocused = useRef(false);
  const Icon = habitIcon(habit.icon);
  const isCheck = habit.goal.type === 'check';
  const hasLog = Boolean(habit.todayLog) && !habit.todaySkipped;

  useEffect(() => {
    if (!noteFocused.current) setNote(habit.todayLog?.note ?? '');
  }, [habit.todayLog?.updated]);

  async function run(task: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (runError) {
      setError(errorMessage(runError));
    } finally {
      setBusy(false);
    }
  }

  function toggle(): void {
    void run(async () => {
      if (hasLog) await onRemove();
      else await onLog(1, '');
    });
  }

  function saveNote(): void {
    if (!habit.todayLog || note === habit.todayLog.note) return;
    void run(() => onNote(note.trim()));
  }

  const progress = habit.goal.type === 'check' ? 1 : progressRatio(habit);
  const percent = Math.round(Math.min(Math.max(progress, 0), 1) * 100);

  return (
    <article
      className={`hv-card${habit.todayDone ? ' done' : ''}${
        habit.todaySkipped ? ' skipped' : ''
      }${focused ? ' focused' : ''}`}
      data-testid={`habit-card-${habit.id}`}
      data-focus-id={habit.id}
      style={{ '--habit-accent': habit.color } as CSSProperties}
      onClick={onFocus}
    >
      <div className="hv-card-main">
        <span className="hv-icon">
          <Icon size={20} />
        </span>
        <div className="hv-info">
          <strong>{habit.name}</strong>
          <small>
            {scheduleLabel(habit.schedule)} · {goalLabel(habit.goal)} · 连续{' '}
            {habit.streak} {habit.streakUnit === 'week' ? '周' : '天'}
          </small>
          <span className="hv-progress" data-testid={`habit-progress-${habit.id}`}>
            {progressText(habit)}
          </span>
        </div>
        <span className="hv-percent" aria-hidden="true">
          {percent}%
        </span>
      </div>

      <div className="hv-actions">
        {isCheck && (
          <button
            className={hasLog ? '' : 'hv-primary'}
            data-testid={`habit-toggle-${habit.id}`}
            onClick={(event) => {
              event.stopPropagation();
              toggle();
            }}
            disabled={busy}
          >
            <Check size={15} />
            {hasLog ? '撤销' : '完成'}
          </button>
        )}

        {!isCheck && (
          <>
            {habit.goal.type === 'atLeast' && (
              <button
                data-testid={`habit-plus-${habit.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void run(() =>
                    onLog(habit.todayValue + 1, habit.todayLog?.note ?? ''),
                  );
                }}
                disabled={busy}
              >
                <Plus size={14} />1
              </button>
            )}
            <button
              className={habit.todayDone ? '' : 'hv-primary'}
              data-testid={`habit-log-${habit.id}`}
              onClick={(event) => {
                event.stopPropagation();
                setDialogOpen(true);
              }}
              disabled={busy}
            >
              {hasLog ? '修改' : '记录'}
            </button>
          </>
        )}

        {habit.todaySkipped ? (
          <button
            data-testid={`habit-unskip-${habit.id}`}
            onClick={(event) => {
              event.stopPropagation();
              void run(onRemove);
            }}
            disabled={busy}
          >
            <RotateCcw size={14} />
            取消跳过
          </button>
        ) : (
          <button
            data-testid={`habit-skip-${habit.id}`}
            onClick={(event) => {
              event.stopPropagation();
              void run(onSkip);
            }}
            disabled={busy}
          >
            跳过
          </button>
        )}
      </div>

      {habit.noteEnabled && habit.todayLog && !habit.todaySkipped && (
        <input
          className="hv-note"
          data-testid={`habit-note-${habit.id}`}
          placeholder="写一句备注（可选）"
          value={note}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          onFocus={() => {
            noteFocused.current = true;
          }}
          onBlur={() => {
            noteFocused.current = false;
            saveNote();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      )}

      {error && <p className="hv-error">{error}</p>}

      {dialogOpen && (
        <ValueDialog
          habit={habit}
          onClose={() => setDialogOpen(false)}
          onSave={(value, valueNote) => onLog(value, valueNote)}
        />
      )}
    </article>
  );
}

function progressRatio(habit: HabitTodaySummary): number {
  if (habit.goal.type === 'atLeast') {
    return habit.goal.target > 0 ? habit.todayValue / habit.goal.target : 0;
  }
  if (habit.goal.type === 'duration') {
    return habit.goal.minutes > 0
      ? habit.todayValue / habit.goal.minutes
      : 0;
  }
  if (habit.goal.type === 'atMost') {
    if (habit.todayValue <= habit.goal.limit) return 1;
    return habit.goal.limit / Math.max(habit.todayValue, 1);
  }
  return habit.todayDone ? 1 : 0;
}
