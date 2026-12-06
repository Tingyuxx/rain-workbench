import { useEffect, useState } from 'react';
import { invoke } from './rpc';
import type { MediaAsset, MediaUsageNote } from './types';

interface MediaDetailProps {
  asset: MediaAsset;
  onClose: () => void;
  onUpdated: (asset: MediaAsset) => void;
  onDeleted: (id: string) => void;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

export function MediaDetail({
  asset,
  onClose,
  onUpdated,
  onDeleted,
}: MediaDetailProps) {
  const [title, setTitle] = useState(asset.title);
  const [tags, setTags] = useState(asset.tags);
  const [tagInput, setTagInput] = useState('');
  const [favorite, setFavorite] = useState(asset.favorite);
  const [usage, setUsage] = useState<MediaUsageNote[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void invoke<{ notes: MediaUsageNote[] }>('media.usage', { id: asset.id })
      .then((result) => {
        if (!cancelled) setUsage(result?.notes ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [asset.id]);

  async function update(patch: {
    title?: string;
    tags?: string[];
    favorite?: boolean;
  }): Promise<void> {
    try {
      const updated = await invoke<MediaAsset>('media.update', {
        id: asset.id,
        ...patch,
      });
      if (updated) onUpdated(updated);
      setError('');
    } catch (updateError) {
      setError(
        updateError instanceof Error ? updateError.message : String(updateError),
      );
    }
  }

  function saveTitle(): void {
    const next = title.trim() || asset.title;
    setTitle(next);
    if (next !== asset.title) void update({ title: next });
  }

  function addTag(): void {
    const value = tagInput.trim().replace(/^#/, '').slice(0, 40);
    setTagInput('');
    if (!value || tags.some((tag) => tag.toLowerCase() === value.toLowerCase())) {
      return;
    }
    const next = [...tags, value].slice(0, 20);
    setTags(next);
    void update({ tags: next });
  }

  function removeTag(tag: string): void {
    const next = tags.filter((item) => item !== tag);
    setTags(next);
    void update({ tags: next });
  }

  function toggleFavorite(): void {
    const next = !favorite;
    setFavorite(next);
    void update({ favorite: next });
  }

  async function remove(): Promise<void> {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    try {
      await invoke('media.delete', {
        id: asset.id,
        force: usage.length > 0,
      });
      onDeleted(asset.id);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : String(deleteError),
      );
    }
  }

  return (
    <div
      className="media-modal"
      data-testid="media-detail"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="media-detail">
        <div className="media-detail-preview">
          {asset.kind === 'video' ? (
            <video
              className="media-detail-video"
              data-testid="media-detail-video"
              src={asset.url}
              controls
              preload="metadata"
            />
          ) : (
            <img src={asset.url} alt={title} data-testid="media-detail-image" />
          )}
        </div>

        <div className="media-detail-body">
          <div className="media-detail-head">
            <input
              className="media-title-input"
              data-testid="media-detail-title"
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={saveTitle}
            />
            <button
              className={`media-star${favorite ? ' active' : ''}`}
              data-testid="media-favorite"
              title={favorite ? '取消收藏' : '收藏'}
              onClick={toggleFavorite}
            >
              {favorite ? '★' : '☆'}
            </button>
            <button
              className="media-close"
              data-testid="media-detail-close"
              onClick={onClose}
            >
              ×
            </button>
          </div>

          <div className="media-tags">
            {tags.map((tag) => (
              <span key={tag} className="media-tag">
                {tag}
                <button
                  type="button"
                  aria-label={`移除标签 ${tag}`}
                  onClick={() => removeTag(tag)}
                >
                  ×
                </button>
              </span>
            ))}
            <input
              className="media-tag-input"
              data-testid="media-tag-input"
              placeholder="+ 标签"
              maxLength={40}
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ',') {
                  event.preventDefault();
                  addTag();
                }
              }}
            />
          </div>

          <dl className="media-meta">
            <div>
              <dt>大小</dt>
              <dd>{formatSize(asset.size)}</dd>
            </div>
            <div>
              <dt>类型</dt>
              <dd>{asset.mime}</dd>
            </div>
            <div>
              <dt>导入时间</dt>
              <dd>{formatDate(asset.created)}</dd>
            </div>
            <div>
              <dt>原始文件</dt>
              <dd title={asset.originalName}>{asset.originalName}</dd>
            </div>
            <div>
              <dt>引用</dt>
              <dd data-testid="media-usage">
                {usage.length === 0
                  ? '暂无笔记引用'
                  : `${usage.length} 篇笔记引用`}
              </dd>
            </div>
          </dl>

          {usage.length > 0 && (
            <ul className="media-usage-list">
              {usage.map((note) => (
                <li key={note.id}>{note.title}</li>
              ))}
            </ul>
          )}

          {error && <p className="media-error">{error}</p>}

          <div className="media-detail-actions">
            {confirming ? (
              <>
                <span className="media-confirm-text">
                  {usage.length > 0
                    ? `被 ${usage.length} 篇笔记引用，仍要删除？`
                    : '确定删除？'}
                </span>
                <button
                  className="media-danger"
                  data-testid="media-delete-confirm"
                  onClick={() => void remove()}
                >
                  删除
                </button>
                <button onClick={() => setConfirming(false)}>取消</button>
              </>
            ) : (
              <button
                className="media-danger"
                data-testid="media-delete"
                onClick={() => setConfirming(true)}
              >
                删除
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
