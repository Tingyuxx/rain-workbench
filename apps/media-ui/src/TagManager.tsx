import { useEffect, useState } from 'react';
import { invoke } from './rpc';
import { errorMessage } from './media-utils';
import type { MediaKind } from './types';

interface TagRow {
  tag: string;
  count: number;
}

interface TagManagerProps {
  kind: MediaKind;
  onClose: () => void;
  onChanged: () => void;
}

export function TagManager({ kind, onClose, onChanged }: TagManagerProps) {
  const [tags, setTags] = useState<TagRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ from: string; value: string } | null>(
    null,
  );
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function reload(): Promise<void> {
    try {
      const result = await invoke<{ tags: TagRow[] }>('media.tags', {
        action: 'summary',
        kind,
      });
      setTags(result?.tags ?? []);
      setError('');
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  async function rename(from: string, to: string): Promise<void> {
    const target = to.trim();
    if (!target || target === from) {
      setEditing(null);
      return;
    }
    setBusy(true);
    try {
      await invoke('media.tags', { action: 'rename', kind, from, to: target });
      setEditing(null);
      await reload();
      onChanged();
    } catch (renameError) {
      setError(errorMessage(renameError));
    } finally {
      setBusy(false);
    }
  }

  async function remove(tag: string): Promise<void> {
    setBusy(true);
    try {
      await invoke('media.tags', { action: 'delete', kind, tag });
      setConfirmDelete(null);
      await reload();
      onChanged();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="media-modal"
      data-testid="media-tag-manager"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="media-tag-manager">
        <header className="media-tag-manager-head">
          <strong>标签管理</strong>
          <button
            className="media-close"
            data-testid="media-tag-manager-close"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {error && <p className="media-error">{error}</p>}
        {loading ? (
          <p className="media-tag-empty">正在加载…</p>
        ) : tags.length === 0 ? (
          <p className="media-tag-empty">还没有标签</p>
        ) : (
          <ul className="media-tag-list">
            {tags.map(({ tag, count }) => (
              <li
                key={tag}
                className="media-tag-row"
                data-testid={`media-tag-row-${tag}`}
              >
                {editing?.from === tag ? (
                  <>
                    <input
                      className="media-tag-edit"
                      data-testid={`media-tag-input-${tag}`}
                      value={editing.value}
                      maxLength={40}
                      autoFocus
                      onChange={(event) =>
                        setEditing({ from: tag, value: event.target.value })
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          void rename(tag, editing.value);
                        } else if (event.key === 'Escape') {
                          setEditing(null);
                        }
                      }}
                    />
                    <button
                      data-testid={`media-tag-save-${tag}`}
                      disabled={busy}
                      onClick={() => void rename(tag, editing.value)}
                    >
                      保存
                    </button>
                    <button onClick={() => setEditing(null)}>取消</button>
                  </>
                ) : (
                  <>
                    <span className="media-tag-name">{tag}</span>
                    <span className="media-tag-count">{count}</span>
                    <button
                      data-testid={`media-tag-rename-${tag}`}
                      disabled={busy}
                      onClick={() => setEditing({ from: tag, value: tag })}
                    >
                      重命名
                    </button>
                    {confirmDelete === tag ? (
                      <>
                        <button
                          className="media-danger"
                          data-testid={`media-tag-confirm-${tag}`}
                          disabled={busy}
                          onClick={() => void remove(tag)}
                        >
                          确认删除
                        </button>
                        <button onClick={() => setConfirmDelete(null)}>
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        className="media-danger"
                        data-testid={`media-tag-delete-${tag}`}
                        disabled={busy}
                        onClick={() => setConfirmDelete(tag)}
                      >
                        删除
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="media-tag-hint">重命名为已有标签会合并。</p>
      </div>
    </div>
  );
}
