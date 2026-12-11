import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import type { HabitTodaySummary } from './v4-types';

interface ValueDialogProps {
  habit: HabitTodaySummary;
  onClose: () => void;
  onSave: (value: number, note: string) => Promise<void> | void;
}

function initialValue(habit: HabitTodaySummary): string {
  if (habit.todayValue > 0) return String(habit.todayValue);
  if (habit.goal.type === 'atLeast') return String(habit.goal.target);
  if (habit.goal.type === 'duration') return String(habit.goal.minutes);
  if (habit.goal.type === 'atMost') return '0';
  return '';
}

export function ValueDialog({ habit, onClose, onSave }: ValueDialogProps) {
  const modalProps = useModalProps(onClose);
  const [value, setValue] = useState(initialValue(habit));
  const [note, setNote] = useState(habit.todayLog?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const unit =
    habit.goal.type === 'atLeast' ||
    habit.goal.type === 'atMost' ||
    habit.goal.type === 'free'
      ? habit.goal.unit
      : habit.goal.type === 'duration'
        ? '分钟'
        : '';

  async function save(): Promise<void> {
    if (busy) return;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('请填写有效数值');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSave(parsed, note.trim());
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
      setBusy(false);
    }
  }

  return (
    <div className="hv-dialog" data-testid="habits-value-dialog" {...modalProps}>
      <div className="hv-dialog-box">
        <header className="hv-dialog-head">
          <strong>
            {habit.name}
            {unit ? ` · ${unit}` : ''}
          </strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="hv-error">{error}</p>}
        <label className="hv-field">
          <span>数值</span>
          <input
            type="number"
            min={0}
            autoFocus
            data-testid="habits-value-input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save();
            }}
          />
        </label>
        <label className="hv-field">
          <span>备注（可选）</span>
          <input
            data-testid="habits-value-note"
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void save();
            }}
          />
        </label>
        <footer className="hv-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="hv-primary"
            data-testid="habits-value-save"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
