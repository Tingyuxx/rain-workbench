import { useState } from 'react';

interface BatchBarProps {
  count: number;
  total: number;
  busy: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onAddTag: (tag: string) => void;
  onFavorite: () => void;
  onUnfavorite: () => void;
  onDelete: () => void;
  onExit: () => void;
}

export function BatchBar({
  count,
  total,
  busy,
  onSelectAll,
  onClear,
  onAddTag,
  onFavorite,
  onUnfavorite,
  onDelete,
  onExit,
}: BatchBarProps) {
  const [tag, setTag] = useState('');
  const disabled = busy || count === 0;

  const submitTag = (): void => {
    const value = tag.trim();
    if (!value || disabled) return;
    onAddTag(value);
    setTag('');
  };

  return (
    <div className="media-batch-bar" data-testid="media-batch-bar">
      <span className="media-batch-count" data-testid="media-batch-count">
        已选 {count} / {total}
      </span>
      <button onClick={onSelectAll} disabled={busy || count === total}>
        全选
      </button>
      <button onClick={onClear} disabled={busy || count === 0}>
        清空
      </button>
      <span className="media-batch-sep" />
      <input
        className="media-batch-tag"
        data-testid="media-batch-tag"
        placeholder="标签"
        value={tag}
        maxLength={40}
        disabled={busy}
        onChange={(event) => setTag(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitTag();
          }
        }}
      />
      <button
        data-testid="media-batch-add-tag"
        onClick={submitTag}
        disabled={disabled}
      >
        加标签
      </button>
      <button onClick={onFavorite} disabled={disabled}>
        收藏
      </button>
      <button onClick={onUnfavorite} disabled={disabled}>
        取消收藏
      </button>
      <button
        className="media-danger"
        data-testid="media-batch-delete"
        onClick={onDelete}
        disabled={disabled}
      >
        删除
      </button>
      <button data-testid="media-batch-exit" onClick={onExit}>
        退出
      </button>
    </div>
  );
}
