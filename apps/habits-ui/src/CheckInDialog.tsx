import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { HabitRecord, HabitSummary } from './types';
import { errorMessage, formatDateLabel } from './utils';

interface CheckInDialogProps {
  habit: HabitSummary;
  date: string;
  record: HabitRecord | undefined;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export function CheckInDialog({
  habit,
  date,
  record,
  onClose,
  onSaved,
}: CheckInDialogProps) {
  const modalProps = useModalProps(onClose);
  const [value, setValue] = useState(
    String(record?.value ?? (habit.target.type === 'check' ? 1 : '')),
  );
  const [note, setNote] = useState(record?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const showValue = habit.target.type !== 'check';

  async function save(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await invoke('habits.checkIn', {
        habitId: habit.id,
        date,
        value: showValue ? Number(value) || 0 : 1,
        note: note.trim(),
      });
      // 先等新状态回填再关闭，避免立刻重开时读到旧记录
      await onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setBusy(false);
    }
  }

  async function clear(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await invoke('habits.uncheck', { habitId: habit.id, date });
      await onSaved();
      onClose();
    } catch (removeError) {
      setError(errorMessage(removeError));
      setBusy(false);
    }
  }

  return (
    <div
      className="habits-dialog"
      data-testid="habits-checkin-dialog"
      {...modalProps}
    >
      <div className="habits-dialog-box">
        <header className="habits-dialog-head">
          <strong>
            {record ? '修改记录' : '补卡'} · {formatDateLabel(date)}
          </strong>
          <button onClick={onClose}>×</button>
        </header>

        {error && <p className="habits-error">{error}</p>}

        {showValue && (
          <label className="habits-field">
            <span>
              数值
              {habit.target.type === 'count' || habit.target.type === 'free'
                ? `（${habit.target.unit}）`
                : '（分钟）'}
            </span>
            <input
              type="number"
              min={0}
              data-testid="habits-checkin-value"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
        )}

        <label className="habits-field">
          <span>备注</span>
          <input
            data-testid="habits-checkin-note"
            value={note}
            maxLength={200}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>

        <footer className="habits-dialog-actions">
          {record && (
            <button
              className="habits-danger"
              data-testid="habits-checkin-remove"
              onClick={() => void clear()}
              disabled={busy}
            >
              清除记录
            </button>
          )}
          <button onClick={onClose}>取消</button>
          <button
            className="habits-primary"
            data-testid="habits-checkin-save"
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
