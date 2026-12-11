import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { QuickLogV4 } from './v4-types';
import { errorMessage } from './utils';

interface QuickLogPanelProps {
  items: QuickLogV4[];
  onAdd: (input: {
    name: string;
    value: number;
    unit: string;
    note: string;
  }) => Promise<void>;
  onRemove: (item: QuickLogV4) => Promise<void>;
}

export function QuickLogPanel({ items, onAdd, onRemove }: QuickLogPanelProps) {
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState('个');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function add(): Promise<void> {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError('请填写项目名称');
      return;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setError('请填写有效数量');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onAdd({
        name: trimmed,
        value: parsed,
        unit: unit.trim() || '个',
        note: note.trim(),
      });
      setName('');
      setValue('');
      setNote('');
    } catch (addError) {
      setError(errorMessage(addError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="hv-quick" data-testid="habits-quick">
      <header>
        <strong>自由记录</strong>
        <small>项目不固定，当天做了什么就记什么</small>
      </header>

      {items.length > 0 && (
        <ul className="hv-quick-list" data-testid="habits-quick-list">
          {items.map((item) => (
            <li key={item.id} data-testid={`habits-quick-item-${item.id}`}>
              <span>{item.name}</span>
              <strong>
                {item.value} {item.unit}
              </strong>
              {item.note && <small>{item.note}</small>}
              <button
                aria-label={`删除 ${item.name}`}
                onClick={() => void onRemove(item)}
                disabled={busy}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="hv-quick-form">
        <input
          data-testid="habits-quick-name"
          placeholder="项目，如俯卧撑"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void add();
          }}
        />
        <input
          data-testid="habits-quick-value"
          type="number"
          min={0}
          placeholder="数量"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void add();
          }}
        />
        <input
          data-testid="habits-quick-unit"
          placeholder="单位"
          value={unit}
          maxLength={10}
          onChange={(event) => setUnit(event.target.value)}
        />
        <input
          className="hv-quick-note"
          data-testid="habits-quick-note"
          placeholder="备注（可选）"
          value={note}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void add();
          }}
        />
        <button
          className="hv-primary"
          data-testid="habits-quick-save"
          onClick={() => void add()}
          disabled={busy}
        >
          <Plus size={14} />
          记录
        </button>
      </div>

      {error && <p className="hv-error">{error}</p>}
    </section>
  );
}
