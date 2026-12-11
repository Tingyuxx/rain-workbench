import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, History } from 'lucide-react';
import { Heatmap } from './Heatmap';
import { habitIcon } from './icons';
import { ProgressRing } from './ProgressRing';
import { invoke } from './rpc';
import type { HabitRecord, HabitSummary } from './types';
import {
  errorMessage,
  frequencyLabel,
  recordKey,
  targetLabel,
  targetValue,
} from './utils';

interface HabitCardProps {
  habit: HabitSummary;
  records: Map<string, HabitRecord>;
  today: string;
  onChanged: () => Promise<void> | void;
  onPickDate: (habitId: string, date: string) => void;
}

export function HabitCard({
  habit,
  records,
  today,
  onChanged,
  onPickDate,
}: HabitCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const busyRef = useRef(false);
  const noteFocused = useRef(false);
  const todayRecord = records.get(recordKey(habit.id, today));
  const todayChecked = (todayRecord?.value ?? 0) > 0;

  useEffect(() => {
    // 正在输入时不被后台刷新覆盖
    if (!noteFocused.current) setNote(todayRecord?.note ?? '');
  }, [todayRecord?.updated]);

  const Icon = habitIcon(habit.icon);
  const target = targetValue(habit);
  const isCheck = habit.target.type === 'check';
  const weekTimes =
    habit.frequency.type === 'weekly' ? habit.frequency.times : 0;
  const isWeekly = habit.frequency.type === 'weekly';
  const ringMax = isCheck && isWeekly ? weekTimes : target;
  const ringValue =
    isCheck && isWeekly
      ? Math.min(habit.weekValue, weekTimes)
      : isCheck
        ? todayChecked
          ? 1
          : 0
        : habit.todayValue;
  const percent =
    ringMax > 0 ? Math.round(Math.min(ringValue / ringMax, 1) * 100) : 0;

  async function run(task: () => Promise<unknown>): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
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

  async function saveNote(): Promise<void> {
    if (noteSaving || !todayRecord || note === todayRecord.note) return;
    setNoteSaving(true);
    setError('');
    try {
      await invoke('habits.checkIn', {
        habitId: habit.id,
        date: today,
        value: todayRecord.value,
        note: note.trim(),
      });
      await onChanged();
    } catch (noteError) {
      setError(errorMessage(noteError));
    } finally {
      setNoteSaving(false);
    }
  }

  const progressText = isWeekly
    ? `本周 ${habit.weekValue} / ${weekTimes} 次${
        todayChecked ? ' · 今日已打卡' : ''
      }`
    : habit.target.type === 'count'
      ? `今日 ${habit.todayValue} / ${habit.target.amount} ${habit.target.unit}`
      : habit.target.type === 'duration'
        ? `今日 ${habit.todayValue} / ${habit.target.minutes} 分钟`
        : habit.target.type === 'free'
          ? todayChecked
            ? `今日 ${habit.todayValue} ${habit.target.unit}`
            : '今日未记录'
          : todayChecked
            ? '今日已完成'
            : '今日未完成';

  return (
    <article
      className={`habit-card${habit.todayDone ? ' done' : ''}`}
      data-testid={`habit-card-${habit.id}`}
      style={{ '--habit-accent': habit.accent } as CSSProperties}
    >
      <div className="habit-card-main">
        <span className="habit-icon">
          <Icon size={20} />
        </span>

        <div className="habit-info">
          <strong>{habit.name}</strong>
          <small>
            {frequencyLabel(habit)} · {targetLabel(habit)} · 连续 {habit.streak}{' '}
            {habit.streakUnit === 'week' ? '周' : '天'}
          </small>
          <span className="habit-progress-text">{progressText}</span>
        </div>

        <ProgressRing
          value={ringValue}
          max={ringMax}
          size={52}
          color={habit.accent}
          label={`${percent}%`}
        />

        <div className="habit-actions">
          {isCheck && (
            <button
              className={`habit-main-btn${todayChecked ? '' : ' primary'}`}
              data-testid={`habit-toggle-${habit.id}`}
              onClick={() => (todayChecked ? uncheck() : checkIn(1))}
              disabled={busy}
            >
              <Check size={16} />
              {todayChecked ? '撤销' : '完成'}
            </button>
          )}

          {habit.target.type === 'count' && (
            <>
              <button
                data-testid={`habit-plus-${habit.id}`}
                onClick={() => checkIn(habit.todayValue + 1)}
                disabled={busy}
              >
                +1
              </button>
              <button
                className={habit.todayDone ? '' : 'primary'}
                data-testid={`habit-complete-${habit.id}`}
                onClick={() => checkIn(target)}
                disabled={busy || habit.todayDone}
              >
                完成
              </button>
            </>
          )}

          {habit.target.type === 'duration' && (
            <>
              <button
                data-testid={`habit-plus-${habit.id}`}
                onClick={() => checkIn(habit.todayValue + 10)}
                disabled={busy}
              >
                +10 分钟
              </button>
              <button
                className={habit.todayDone ? '' : 'primary'}
                data-testid={`habit-complete-${habit.id}`}
                onClick={() => checkIn(target)}
                disabled={busy || habit.todayDone}
              >
                完成
              </button>
            </>
          )}

          {habit.target.type === 'free' && (
            <button
              className={todayChecked ? '' : 'primary'}
              data-testid={`habit-record-${habit.id}`}
              onClick={() => onPickDate(habit.id, today)}
              disabled={busy}
            >
              {todayChecked ? '修改' : '记录'}
            </button>
          )}

          {!isCheck && todayChecked && (
            <button
              className="habit-undo"
              data-testid={`habit-undo-${habit.id}`}
              onClick={uncheck}
              disabled={busy}
            >
              撤销
            </button>
          )}
        </div>
      </div>

      {habit.note && todayRecord && (
        <input
          className="habit-note"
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
            void saveNote();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      )}

      <button
        className="habit-history-toggle"
        data-testid={`habit-history-${habit.id}`}
        onClick={() => setExpanded((current) => !current)}
      >
        <History size={13} />
        {expanded ? '收起历史' : '历史'}
      </button>

      {expanded && (
        <Heatmap
          habit={habit}
          records={records}
          today={today}
          onPick={(date) => onPickDate(habit.id, date)}
        />
      )}

      {error && <p className="habits-error">{error}</p>}
    </article>
  );
}
