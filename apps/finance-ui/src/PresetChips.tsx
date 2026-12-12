import { useState } from 'react';
import type { EntryPreset } from './types';

interface PresetChipsProps {
  presets: EntryPreset[];
  onApply: (preset: EntryPreset) => void;
  /** 传了就显示「存为模板」输入行；抛错时由外部显示错误。 */
  onSaveTemplate?: (name: string) => Promise<void> | void;
  /** 传了就允许删除模板。 */
  onDeleteTemplate?: (id: string) => void;
}

export function PresetChips({
  presets,
  onApply,
  onSaveTemplate,
  onDeleteTemplate,
}: PresetChipsProps) {
  const [name, setName] = useState('');

  if (presets.length === 0 && !onSaveTemplate) return null;

  async function save(): Promise<void> {
    if (!onSaveTemplate) return;
    const value = name.trim();
    if (!value) return;
    try {
      await onSaveTemplate(value);
      setName('');
    } catch {
      // 错误由外部表单显示
    }
  }

  return (
    <div className="preset-wrap">
      {presets.length > 0 && (
        <div className="preset-chips">
          {presets.map((preset) => (
            <span className="preset-chip" key={`${preset.source}-${preset.id}`}>
              <button
                className="preset-apply"
                data-testid={`finance-preset-${preset.source}-${preset.id}`}
                title={
                  preset.source === 'template'
                    ? `模板：${preset.name}`
                    : '最近使用'
                }
                onClick={() => onApply(preset)}
              >
                {preset.source === 'template' && (
                  <span className="preset-star">★</span>
                )}
                {preset.name}
              </button>
              {preset.source === 'template' && onDeleteTemplate && (
                <button
                  className="preset-delete"
                  data-testid={`finance-preset-delete-${preset.id}`}
                  title="删除模板"
                  onClick={() => onDeleteTemplate(preset.id)}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      {onSaveTemplate && (
        <div className="preset-save">
          <input
            data-testid="finance-preset-name"
            value={name}
            maxLength={20}
            placeholder="存为模板的名字"
            onChange={(event) => setName(event.target.value)}
          />
          <button
            data-testid="finance-preset-save"
            onClick={() => void save()}
            disabled={!name.trim()}
          >
            存为模板
          </button>
        </div>
      )}
    </div>
  );
}
