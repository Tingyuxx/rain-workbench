import { useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { NavGroup, NavLink } from './types';
import { errorMessage } from './utils';

interface LinkDialogProps {
  link: NavLink | null;
  groups: NavGroup[];
  defaultGroupId: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export function LinkDialog({
  link,
  groups,
  defaultGroupId,
  onClose,
  onSaved,
}: LinkDialogProps) {
  const modalProps = useModalProps(onClose);
  const [title, setTitle] = useState(link?.title ?? '');
  const [url, setUrl] = useState(link?.url ?? '');
  const [description, setDescription] = useState(link?.description ?? '');
  const [groupId, setGroupId] = useState<string | null>(
    link ? link.groupId : defaultGroupId,
  );
  const [icon, setIcon] = useState<string | null>(link?.icon ?? null);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function fetchIcon(): Promise<void> {
    if (!url.trim()) {
      setError('请先填写网址');
      return;
    }
    setFetching(true);
    setError('');
    try {
      const result = await invoke<{ icon: string | null }>('nav.fetchIcon', {
        url: url.trim(),
      });
      if (result?.icon) {
        setIcon(result.icon);
      } else {
        // 抓取失败保留已有图标，避免一次失败把原图标清掉
        setError('没有抓到图标，已保留原有图标或使用首字母');
      }
    } catch (fetchError) {
      setError(errorMessage(fetchError));
    } finally {
      setFetching(false);
    }
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError('');
    try {
      await invoke('nav.saveLink', {
        ...(link ? { id: link.id } : {}),
        groupId,
        title: title.trim(),
        url: url.trim(),
        description: description.trim(),
        icon,
        ...(link ? {} : { fetchIcon: !icon }),
      });
      onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <div className="nav-dialog" data-testid="nav-link-dialog" {...modalProps}>
      <div className="nav-dialog-box">
        <header className="nav-dialog-head">
          <strong>{link ? '编辑站点' : '新增站点'}</strong>
          <button data-testid="nav-link-dialog-close" onClick={onClose}>
            ×
          </button>
        </header>

        {error && <p className="nav-error">{error}</p>}

        <label className="nav-field">
          <span>标题</span>
          <input
            data-testid="nav-link-title"
            value={title}
            maxLength={100}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label className="nav-field">
          <span>网址</span>
          <input
            data-testid="nav-link-url"
            value={url}
            maxLength={2000}
            placeholder="https://"
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>

        <label className="nav-field">
          <span>描述</span>
          <input
            data-testid="nav-link-description"
            value={description}
            maxLength={200}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>

        <label className="nav-field">
          <span>分组</span>
          <select
            data-testid="nav-link-group"
            value={groupId ?? ''}
            onChange={(event) => setGroupId(event.target.value || null)}
          >
            <option value="">未分组</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>

        <div className="nav-icon-row">
          {icon ? (
            <img className="nav-icon-preview" src={icon} alt="" />
          ) : (
            <span className="nav-icon-preview nav-icon-fallback">
              {(title.trim()[0] ?? '?').toUpperCase()}
            </span>
          )}
          <button
            type="button"
            data-testid="nav-fetch-icon"
            onClick={() => void fetchIcon()}
            disabled={fetching}
          >
            {fetching ? '抓取中…' : '重新抓取图标'}
          </button>
        </div>

        <footer className="nav-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="nav-primary"
            data-testid="nav-link-save"
            onClick={() => void save()}
            disabled={saving || !title.trim() || !url.trim()}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
