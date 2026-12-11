import { useState } from 'react';
import { Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { invoke } from './rpc';
import type { CustomHabit, FreeRecord } from './types';
import { errorMessage } from './utils';

interface FreeCheckInProps {
  today: string;
  records: FreeRecord[];
  customHabits: CustomHabit[];
  onChanged: () => Promise<void> | void;
}

interface FormState {
  name: string;
  value: string;
  unit: string;
  note: string;
  persist: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  value: '',
  unit: '个',
  note: '',
  persist: false,
};

export function FreeCheckIn({
  today,
  records,
  customHabits,
  onChanged,
}: FreeCheckInProps) {
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function update<K extends keyof FormState>(key: K, value: FormState[K]): void {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function reset(): void {
    setForm(EMPTY_FORM);
    setEditingId(null);
  }

  function startEdit(record: FreeRecord): void {
    setEditingId(record.id);
    setForm({
      name: record.name,
      value: String(record.value),
      unit: record.unit,
      note: record.note,
      persist: false,
    });
    setError('');
  }

  async function save(): Promise<void> {
    const name = form.name.trim();
    if (!name) {
      setError('请填写项目名称');
      return;
    }
    const value = Number(form.value);
    if (!Number.isFinite(value) || value < 0) {
      setError('请填写有效数量');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (editingId) {
        await invoke('habits.free.save', {
          id: editingId,
          date: today,
          name,
          value,
          unit: form.unit.trim() || '个',
          note: form.note.trim(),
        });
      } else {
        await invoke('habits.quickAdd', {
          date: today,
          name,
          value,
          unit: form.unit.trim() || '个',
          note: form.note.trim(),
          persist: form.persist,
        });
      }
      reset();
      await onChanged();
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function remove(record: FreeRecord): Promise<void> {
    setBusy(true);
    setError('');
    try {
      await invoke('habits.free.delete', { id: record.id });
      if (editingId === record.id) reset();
      await onChanged();
    } catch (removeError) {
      setError(errorMessage(removeError));
    } finally {
      setBusy(false);
    }
  }

  async function toggleCustom(custom: CustomHabit): Promise<void> {
    setBusy(true);
    setError('');
    const paused = custom.pauses.some((pause) => !pause.to);
    try {
      await invoke('habits.custom.archive', {
        id: custom.id,
        archived: !paused,
      });
      await onChanged();
    } catch (archiveError) {
      setError(errorMessage(archiveError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="habits-free" data-testid="habits-free">
      <header className="habits-free-head">
        <div>
          <h2>自由打卡</h2>
          <small>项目不固定，当天做了什么就记什么</small>
        </div>
        <span>{records.length > 0 ? `今日 ${records.length} 项` : '今日未记录'}</span>
      </header>

      {records.length > 0 && (
        <ul className="habits-free-list" data-testid="habits-free-list">
          {records.map((record) => (
            <li key={record.id} data-testid={`habits-free-record-${record.id}`}>
              <span className="habits-free-name">{record.name}</span>
              <strong>
                {record.value} {record.unit}
              </strong>
              {record.note && <small>{record.note}</small>}
              <span className="habits-free-actions">
                <button
                  aria-label={`编辑 ${record.name}`}
                  onClick={() => startEdit(record)}
                  disabled={busy}
                >
                  <Pencil size={13} />
                </button>
                <button
                  aria-label={`删除 ${record.name}`}
                  onClick={() => void remove(record)}
                  disabled={busy}
                >
                  <Trash2 size={13} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="habits-free-form">
        <input
          data-testid="habits-free-name"
          placeholder="项目，如俯卧撑"
          value={form.name}
          maxLength={40}
          onChange={(event) => update('name', event.target.value)}
        />
        <input
          data-testid="habits-free-value"
          type="number"
          min={0}
          placeholder="数量"
          value={form.value}
          onChange={(event) => update('value', event.target.value)}
        />
        <input
          data-testid="habits-free-unit"
          placeholder="单位"
          value={form.unit}
          maxLength={10}
          onChange={(event) => update('unit', event.target.value)}
        />
        <input
          data-testid="habits-free-note"
          className="habits-free-note-input"
          placeholder="备注（可选）"
          value={form.note}
          maxLength={200}
          onChange={(event) => update('note', event.target.value)}
        />
        {!editingId && (
          <label className="habits-free-persist">
            <input
              type="checkbox"
              data-testid="habits-free-persist"
              checked={form.persist}
              onChange={(event) => update('persist', event.target.checked)}
            />
            存为常用项
          </label>
        )}
        <button
          className="habits-primary"
          data-testid="habits-free-save"
          onClick={() => void save()}
          disabled={busy}
        >
          {editingId ? '保存' : <><Plus size={14} />记录</>}
        </button>
        {editingId && (
          <button
            data-testid="habits-free-cancel"
            onClick={reset}
            disabled={busy}
          >
            <X size={14} />
            取消
          </button>
        )}
      </div>

      {customHabits.length > 0 && (
        <div className="habits-custom-manage" data-testid="habits-custom-manage">
          <span>常用项</span>
          {customHabits.map((custom) => {
            const paused = custom.pauses.some((pause) => !pause.to);
            return (
              <span
                key={custom.id}
                className={`habits-custom-chip${paused ? ' archived' : ''}`}
              >
                {custom.name}（{custom.unit}）
                <button
                  data-testid={`habits-custom-toggle-${custom.id}`}
                  title={paused ? '恢复常用项' : '停用常用项'}
                  aria-label={`${paused ? '恢复' : '停用'} ${custom.name}`}
                  onClick={() => void toggleCustom(custom)}
                  disabled={busy}
                >
                  {paused ? <RotateCcw size={12} /> : <X size={12} />}
                </button>
              </span>
            );
          })}
        </div>
      )}

      {error && <p className="habits-error">{error}</p>}
    </section>
  );
}
