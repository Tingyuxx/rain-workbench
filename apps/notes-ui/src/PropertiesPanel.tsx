import { useState } from 'react';

interface PropertiesPanelProps {
  properties: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}

const keyPattern = /^[\p{L}\p{N}_-]{1,40}$/u;
const reserved = new Set(['title', 'tags', 'created', 'updated']);

export function PropertiesPanel({
  properties,
  onChange,
}: PropertiesPanelProps) {
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [error, setError] = useState('');
  const entries = Object.entries(properties);

  function setValue(key: string, value: string): void {
    onChange({ ...properties, [key]: value });
  }

  function remove(key: string): void {
    const next = { ...properties };
    delete next[key];
    onChange(next);
  }

  function add(): void {
    const key = keyInput.trim();
    if (!keyPattern.test(key)) {
      setError('属性名只能用中英文、数字、下划线或短横线（1–40 字符）');
      return;
    }
    if (reserved.has(key)) {
      setError(`${key} 是保留字段`);
      return;
    }
    if (key in properties) {
      setError('属性已存在');
      return;
    }
    if (entries.length >= 50) {
      setError('最多 50 个属性');
      return;
    }
    onChange({ ...properties, [key]: valueInput.slice(0, 1000) });
    setKeyInput('');
    setValueInput('');
    setError('');
  }

  return (
    <details className="notes-properties" data-testid="notes-properties">
      <summary>属性{entries.length > 0 ? `（${entries.length}）` : ''}</summary>
      <div className="notes-properties-body">
        {entries.map(([key, value]) => (
          <div className="notes-property-row" key={key}>
            <span className="notes-property-key" title={key}>
              {key}
            </span>
            <input
              className="notes-property-value"
              data-testid={`notes-property-value-${key}`}
              value={value}
              maxLength={1000}
              onChange={(event) => setValue(key, event.target.value)}
            />
            <button
              type="button"
              data-testid={`notes-property-remove-${key}`}
              onClick={() => remove(key)}
            >
              ×
            </button>
          </div>
        ))}

        <div className="notes-property-row new">
          <input
            className="notes-property-key-input"
            data-testid="notes-property-add-key"
            placeholder="属性名"
            maxLength={40}
            value={keyInput}
            onChange={(event) => setKeyInput(event.target.value)}
          />
          <input
            className="notes-property-value"
            data-testid="notes-property-add-value"
            placeholder="值"
            maxLength={1000}
            value={valueInput}
            onChange={(event) => setValueInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                add();
              }
            }}
          />
          <button
            type="button"
            data-testid="notes-property-add"
            onClick={add}
          >
            添加
          </button>
        </div>

        {error && <p className="notes-property-error">{error}</p>}
      </div>
    </details>
  );
}
