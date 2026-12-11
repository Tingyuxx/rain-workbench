import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { NavGroup } from './types';
import { errorMessage } from './utils';

const COLUMN_OPTIONS = [
  { value: 0, label: '自适应' },
  { value: 2, label: '2 列' },
  { value: 3, label: '3 列' },
  { value: 4, label: '4 列' },
  { value: 6, label: '6 列' },
];

interface GroupLayoutDialogProps {
  group: NavGroup;
  onClose: () => void;
  onSaved: () => void;
}

export function GroupLayoutDialog({
  group,
  onClose,
  onSaved,
}: GroupLayoutDialogProps) {
  const modalProps = useModalProps(onClose);
  const [columns, setColumns] = useState(group.columns);
  const [display, setDisplay] = useState<'card' | 'compact'>(group.display);
  const [collapsed, setCollapsed] = useState(group.collapsed);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(): Promise<void> {
    setSaving(true);
    setError('');
    try {
      await invoke('nav.setGroupLayout', {
        id: group.id,
        columns,
        display,
        collapsed,
      });
      onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <div
      className="nav-dialog"
      data-testid="nav-group-layout-dialog"
      {...modalProps}
    >
      <div className="nav-dialog-box">
        <header className="nav-dialog-head">
          <strong>分组设置 · {group.name}</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>

        {error && <p className="nav-error">{error}</p>}

        <label className="nav-field">
          <span>列数</span>
          <select
            data-testid="nav-layout-columns"
            value={columns}
            onChange={(event) => setColumns(Number(event.target.value))}
          >
            {COLUMN_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="nav-field">
          <span>显示模式</span>
          <select
            data-testid="nav-layout-display"
            value={display}
            onChange={(event) =>
              setDisplay(event.target.value === 'compact' ? 'compact' : 'card')
            }
          >
            <option value="card">卡片</option>
            <option value="compact">紧凑（书签）</option>
          </select>
        </label>

        <label className="nav-checkbox">
          <input
            type="checkbox"
            data-testid="nav-layout-collapsed"
            checked={collapsed}
            onChange={(event) => setCollapsed(event.target.checked)}
          />
          <span>默认折叠该分组</span>
        </label>

        <footer className="nav-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="nav-primary"
            data-testid="nav-layout-save"
            onClick={() => void save()}
            disabled={saving}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
