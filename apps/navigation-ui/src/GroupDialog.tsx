import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { NavGroup } from './types';
import { errorMessage } from './utils';

interface GroupDialogProps {
  group: NavGroup | null;
  onClose: () => void;
  onSaved: () => void;
}

export function GroupDialog({ group, onClose, onSaved }: GroupDialogProps) {
  const modalProps = useModalProps(onClose);
  const [name, setName] = useState(group?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(): Promise<void> {
    setSaving(true);
    setError('');
    try {
      await invoke('nav.saveGroup', {
        ...(group ? { id: group.id } : {}),
        name: name.trim(),
      });
      onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <div className="nav-dialog" data-testid="nav-group-dialog" {...modalProps}>
      <div className="nav-dialog-box">
        <header className="nav-dialog-head">
          <strong>{group ? '重命名分组' : '新增分组'}</strong>
          <button
            data-testid="nav-group-dialog-close"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {error && <p className="nav-error">{error}</p>}

        <label className="nav-field">
          <span>名称</span>
          <input
            data-testid="nav-group-name"
            value={name}
            maxLength={40}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && name.trim()) {
                event.preventDefault();
                void save();
              }
            }}
          />
        </label>

        <footer className="nav-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="nav-primary"
            data-testid="nav-group-save"
            onClick={() => void save()}
            disabled={saving || !name.trim()}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
