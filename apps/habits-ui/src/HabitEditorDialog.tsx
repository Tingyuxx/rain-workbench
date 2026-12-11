import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import type {
  HabitGoal,
  HabitGroupV4,
  HabitSchedule,
  HabitV4,
} from './v4-types';
import { toDateKey } from './utils';

export interface HabitSaveDraft {
  id?: string;
  name: string;
  icon: string;
  color: string;
  groupId: string | null;
  schedule: HabitSchedule;
  goal: HabitGoal;
  noteEnabled: boolean;
}

interface HabitEditorDialogProps {
  habit?: HabitV4;
  initial?: Partial<HabitSaveDraft>;
  groups: HabitGroupV4[];
  onClose: () => void;
  onSave: (draft: HabitSaveDraft) => Promise<void>;
}

const ICONS = ['circle', 'droplets', 'moon', 'book', 'sport', 'leaf', 'palette', 'sparkles'];
const COLORS = ['#2f7d95', '#3f9f63', '#5b7bd5', '#b06a3c', '#6a5fbf', '#3f8f5a'];
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

type ScheduleType = HabitSchedule['type'];
type GoalType = HabitGoal['type'];

function scheduleTypeOf(habit?: HabitV4): ScheduleType {
  return habit?.schedule.type ?? 'daily';
}

function goalTypeOf(habit?: HabitV4): GoalType {
  return habit?.goal.type ?? 'check';
}

export function HabitEditorDialog({
  habit,
  initial,
  groups,
  onClose,
  onSave,
}: HabitEditorDialogProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState(habit?.name ?? initial?.name ?? '');
  const [icon, setIcon] = useState(habit?.icon ?? initial?.icon ?? 'circle');
  const [color, setColor] = useState(habit?.color ?? initial?.color ?? COLORS[0]);
  const [groupId, setGroupId] = useState(
    habit?.groupId ?? initial?.groupId ?? '',
  );
  const [scheduleType, setScheduleType] = useState<ScheduleType>(
    initial?.schedule?.type ?? scheduleTypeOf(habit),
  );
  const [days, setDays] = useState<number[]>(
    habit?.schedule.type === 'weekdays'
      ? habit.schedule.days
      : initial?.schedule?.type === 'weekdays'
        ? initial.schedule.days
        : [1, 2, 3, 4, 5],
  );
  const [times, setTimes] = useState(
    habit?.schedule.type === 'timesPerWeek'
      ? habit.schedule.times
      : initial?.schedule?.type === 'timesPerWeek'
        ? initial.schedule.times
        : 3,
  );
  const [everyN, setEveryN] = useState(
    habit?.schedule.type === 'everyNDays'
      ? habit.schedule.n
      : initial?.schedule?.type === 'everyNDays'
        ? initial.schedule.n
        : 2,
  );
  const [anchor] = useState(
    habit?.schedule.type === 'everyNDays'
      ? habit.schedule.anchor
      : toDateKey(new Date()),
  );
  const [goalType, setGoalType] = useState<GoalType>(
    initial?.goal?.type ?? goalTypeOf(habit),
  );
  const [amount, setAmount] = useState(() => {
    const goal = habit?.goal ?? initial?.goal;
    if (goal?.type === 'atLeast') return goal.target;
    if (goal?.type === 'atMost') return goal.limit;
    if (goal?.type === 'duration') return goal.minutes;
    return 1;
  });
  const [unit, setUnit] = useState(() => {
    const goal = habit?.goal ?? initial?.goal;
    if (goal?.type === 'atLeast' || goal?.type === 'atMost' || goal?.type === 'free') {
      return goal.unit;
    }
    return '个';
  });
  const [noteEnabled, setNoteEnabled] = useState(
    habit?.noteEnabled ?? initial?.noteEnabled ?? true,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function buildSchedule(): HabitSchedule {
    if (scheduleType === 'weekdays') {
      return { type: 'weekdays', days: [...days].sort() };
    }
    if (scheduleType === 'timesPerWeek') {
      return { type: 'timesPerWeek', times };
    }
    if (scheduleType === 'everyNDays') {
      return { type: 'everyNDays', n: everyN, anchor };
    }
    return { type: 'daily' };
  }

  function buildGoal(): HabitGoal {
    if (goalType === 'atLeast') {
      return { type: 'atLeast', target: amount, unit: unit.trim() || '个' };
    }
    if (goalType === 'atMost') {
      return { type: 'atMost', limit: amount, unit: unit.trim() || '个' };
    }
    if (goalType === 'duration') {
      return { type: 'duration', minutes: amount };
    }
    if (goalType === 'free') {
      return { type: 'free', unit: unit.trim() || '个' };
    }
    return { type: 'check' };
  }

  async function save(): Promise<void> {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('请填写习惯名称');
      return;
    }
    if (scheduleType === 'weekdays' && days.length === 0) {
      setError('请至少选择一个星期几');
      return;
    }
    if (
      goalType === 'atLeast' ||
      goalType === 'atMost' ||
      goalType === 'duration'
    ) {
      if (!Number.isFinite(amount) || amount < 0) {
        setError('请填写有效目标');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await onSave({
        ...(habit ? { id: habit.id } : {}),
        name: trimmed,
        icon,
        color,
        groupId: groupId || null,
        schedule: buildSchedule(),
        goal: buildGoal(),
        noteEnabled,
      });
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
      setBusy(false);
    }
  }

  const needsAmount =
    goalType === 'atLeast' || goalType === 'atMost' || goalType === 'duration';
  const needsUnit =
    goalType === 'atLeast' || goalType === 'atMost' || goalType === 'free';

  return (
    <div className="hv-dialog" data-testid="habit-editor" {...modalProps}>
      <div className="hv-dialog-box hv-editor-box">
        <header className="hv-dialog-head">
          <strong>{habit ? '编辑习惯' : '新建习惯'}</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="hv-error">{error}</p>}

        <label className="hv-field">
          <span>名称</span>
          <input
            autoFocus
            data-testid="habit-editor-name"
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <div className="hv-editor-row">
          <label className="hv-field">
            <span>图标</span>
            <select
              data-testid="habit-editor-icon"
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
            >
              {ICONS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="hv-field">
            <span>颜色</span>
            <select
              data-testid="habit-editor-color"
              value={color}
              onChange={(event) => setColor(event.target.value)}
            >
              {COLORS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="hv-field">
            <span>分组</span>
            <select
              data-testid="habit-editor-group"
              value={groupId}
              onChange={(event) => setGroupId(event.target.value)}
            >
              <option value="">未分组</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="hv-field">
          <span>频率</span>
          <select
            data-testid="habit-editor-schedule"
            value={scheduleType}
            onChange={(event) =>
              setScheduleType(event.target.value as ScheduleType)
            }
          >
            <option value="daily">每天</option>
            <option value="weekdays">指定星期</option>
            <option value="timesPerWeek">每周 N 次</option>
            <option value="everyNDays">每隔 N 天</option>
          </select>
        </label>

        {scheduleType === 'weekdays' && (
          <div className="hv-weekdays" data-testid="habit-editor-weekdays">
            {WEEKDAYS.map((label, index) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={days.includes(index)}
                  onChange={(event) => {
                    setDays((current) =>
                      event.target.checked
                        ? [...current, index]
                        : current.filter((day) => day !== index),
                    );
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        )}

        {scheduleType === 'timesPerWeek' && (
          <label className="hv-field">
            <span>每周次数</span>
            <input
              type="number"
              min={1}
              max={7}
              data-testid="habit-editor-times"
              value={times}
              onChange={(event) => setTimes(Number(event.target.value))}
            />
          </label>
        )}

        {scheduleType === 'everyNDays' && (
          <label className="hv-field">
            <span>间隔天数</span>
            <input
              type="number"
              min={2}
              max={365}
              data-testid="habit-editor-every"
              value={everyN}
              onChange={(event) => setEveryN(Number(event.target.value))}
            />
          </label>
        )}

        <label className="hv-field">
          <span>目标</span>
          <select
            data-testid="habit-editor-goal"
            value={goalType}
            onChange={(event) => setGoalType(event.target.value as GoalType)}
          >
            <option value="check">完成一次</option>
            <option value="atLeast">至少 N</option>
            <option value="atMost">不超过 N（负向）</option>
            <option value="duration">时长（分钟）</option>
            <option value="free">自由数值</option>
          </select>
        </label>

        {(needsAmount || needsUnit) && (
          <div className="hv-editor-row">
            {needsAmount && (
              <label className="hv-field">
                <span>{goalType === 'duration' ? '分钟' : '目标值'}</span>
                <input
                  type="number"
                  min={0}
                  data-testid="habit-editor-amount"
                  value={amount}
                  onChange={(event) => setAmount(Number(event.target.value))}
                />
              </label>
            )}
            {needsUnit && (
              <label className="hv-field">
                <span>单位</span>
                <input
                  data-testid="habit-editor-unit"
                  value={unit}
                  maxLength={10}
                  onChange={(event) => setUnit(event.target.value)}
                />
              </label>
            )}
          </div>
        )}

        <label className="hv-field checkbox">
          <input
            type="checkbox"
            data-testid="habit-editor-note"
            checked={noteEnabled}
            onChange={(event) => setNoteEnabled(event.target.checked)}
          />
          <span>允许写每日备注</span>
        </label>

        <footer className="hv-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="hv-primary"
            data-testid="habit-editor-save"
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
