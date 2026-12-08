import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { Habit } from './types';
import { errorMessage } from './utils';

interface HabitDialogProps {
  habit: Habit | null;
  onClose: () => void;
  onSaved: () => void;
}

const WEEKDAYS = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 0, label: '日' },
];

export function HabitDialog({ habit, onClose, onSaved }: HabitDialogProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState(habit?.name ?? '');
  const [freqType, setFreqType] = useState<'daily' | 'weekly' | 'days'>(
    habit?.frequency.type ?? 'daily',
  );
  const [times, setTimes] = useState(
    habit?.frequency.type === 'weekly' ? habit.frequency.times : 3,
  );
  const [days, setDays] = useState<number[]>(
    habit?.frequency.type === 'days'
      ? habit.frequency.days
      : [1, 2, 3, 4, 5],
  );
  const [targetType, setTargetType] = useState<'check' | 'count' | 'duration'>(
    habit?.target.type ?? 'check',
  );
  const [amount, setAmount] = useState(
    habit?.target.type === 'count' ? habit.target.amount : 8,
  );
  const [unit, setUnit] = useState(
    habit?.target.type === 'count' ? habit.target.unit : '次',
  );
  const [minutes, setMinutes] = useState(
    habit?.target.type === 'duration' ? habit.target.minutes : 30,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleDay(day: number): void {
    setDays((current) =>
      current.includes(day)
        ? current.filter((item) => item !== day)
        : [...current, day],
    );
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError('');
    try {
      const frequency =
        freqType === 'daily'
          ? { type: 'daily' as const }
          : freqType === 'weekly'
            ? { type: 'weekly' as const, times: Math.min(Math.max(times, 1), 7) }
            : { type: 'days' as const, days: [...days].sort() };
      const target =
        targetType === 'check'
          ? { type: 'check' as const }
          : targetType === 'count'
            ? {
                type: 'count' as const,
                amount: Math.max(Number(amount) || 1, 1),
                unit: unit.trim() || '次',
              }
            : {
                type: 'duration' as const,
                minutes: Math.min(Math.max(Number(minutes) || 1, 1), 1440),
              };

      await invoke('habits.saveHabit', {
        ...(habit ? { id: habit.id } : {}),
        name: name.trim(),
        frequency,
        target,
      });
      onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setSaving(false);
    }
  }

  const daysValid = freqType !== 'days' || days.length > 0;

  return (
    <div className="habits-dialog" data-testid="habits-dialog" {...modalProps}>
      <div className="habits-dialog-box">
        <header className="habits-dialog-head">
          <strong>{habit ? '编辑打卡项' : '新增打卡项'}</strong>
          <button onClick={onClose}>×</button>
        </header>

        {error && <p className="habits-error">{error}</p>}

        <label className="habits-field">
          <span>名称</span>
          <input
            data-testid="habits-name"
            value={name}
            maxLength={40}
            autoFocus
            placeholder="如：运动、阅读、喝水"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <label className="habits-field">
          <span>频率</span>
          <select
            data-testid="habits-frequency"
            value={freqType}
            onChange={(event) =>
              setFreqType(event.target.value as 'daily' | 'weekly' | 'days')
            }
          >
            <option value="daily">每天</option>
            <option value="weekly">每周 N 次</option>
            <option value="days">指定星期</option>
          </select>
        </label>

        {freqType === 'weekly' && (
          <label className="habits-field">
            <span>每周次数</span>
            <input
              type="number"
              min={1}
              max={7}
              data-testid="habits-weekly-times"
              value={times}
              onChange={(event) => setTimes(Number(event.target.value))}
            />
          </label>
        )}

        {freqType === 'days' && (
          <div className="habits-field">
            <span>星期</span>
            <div className="habits-weekdays">
              {WEEKDAYS.map((day) => (
                <button
                  key={day.value}
                  type="button"
                  className={`habits-weekday${
                    days.includes(day.value) ? ' active' : ''
                  }`}
                  onClick={() => toggleDay(day.value)}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="habits-field">
          <span>每日目标</span>
          <select
            data-testid="habits-target"
            value={targetType}
            onChange={(event) =>
              setTargetType(
                event.target.value as 'check' | 'count' | 'duration',
              )
            }
          >
            <option value="check">完成即打卡</option>
            <option value="count">数量目标</option>
            <option value="duration">时长目标</option>
          </select>
        </label>

        {targetType === 'count' && (
          <div className="habits-field-row">
            <label className="habits-field">
              <span>数量</span>
              <input
                type="number"
                min={1}
                data-testid="habits-amount"
                value={amount}
                onChange={(event) => setAmount(Number(event.target.value))}
              />
            </label>
            <label className="habits-field">
              <span>单位</span>
              <input
                data-testid="habits-unit"
                value={unit}
                maxLength={10}
                onChange={(event) => setUnit(event.target.value)}
              />
            </label>
          </div>
        )}

        {targetType === 'duration' && (
          <label className="habits-field">
            <span>分钟</span>
            <input
              type="number"
              min={1}
              max={1440}
              data-testid="habits-minutes"
              value={minutes}
              onChange={(event) => setMinutes(Number(event.target.value))}
            />
          </label>
        )}

        <footer className="habits-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="habits-primary"
            data-testid="habits-save"
            onClick={() => void save()}
            disabled={saving || !name.trim() || !daysValid}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
