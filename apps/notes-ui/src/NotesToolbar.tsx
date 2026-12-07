import { History, ImagePlus, ListTree } from 'lucide-react';

interface NotesToolbarProps {
  title: string;
  onTitle: (value: string) => void;
  tags: string[];
  onRemoveTag: (tag: string) => void;
  tagInput: string;
  onTagInput: (value: string) => void;
  onAddTag: () => void;
  onInsertMedia: () => void;
  onOpenHistory: () => void;
  showOutline: boolean;
  onToggleOutline: () => void;
  status: 'idle' | 'saving' | 'saved' | 'error';
  onRetry: () => void;
  confirmDelete: boolean;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}

export function NotesToolbar({
  title,
  onTitle,
  tags,
  onRemoveTag,
  tagInput,
  onTagInput,
  onAddTag,
  onInsertMedia,
  onOpenHistory,
  showOutline,
  onToggleOutline,
  status,
  onRetry,
  confirmDelete,
  onConfirmDelete,
  onCancelDelete,
  onDelete,
}: NotesToolbarProps) {
  const statusText =
    status === 'saving'
      ? '保存中…'
      : status === 'error'
        ? '保存失败'
        : '已保存';

  return (
    <div className="notes-toolbar">
      <input
        className="notes-title"
        data-testid="notes-title"
        value={title}
        placeholder="笔记标题"
        maxLength={200}
        onChange={(event) => onTitle(event.target.value)}
      />

      <div className="notes-tags">
        {tags.map((tag) => (
          <span key={tag} className="notes-tag">
            {tag}
            <button
              type="button"
              aria-label={`移除标签 ${tag}`}
              onClick={() => onRemoveTag(tag)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          className="notes-tag-input"
          data-testid="notes-tag-input"
          value={tagInput}
          placeholder="+ 标签"
          maxLength={40}
          onChange={(event) => onTagInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              onAddTag();
            }
          }}
        />
      </div>

      <button
        className="notes-outline-toggle"
        data-testid="notes-insert-media"
        title="从媒体库插入图片或视频"
        onClick={onInsertMedia}
      >
        <ImagePlus size={14} />
        插入媒体
      </button>

      <button
        className="notes-outline-toggle"
        data-testid="notes-history-open"
        title="查看历史快照"
        onClick={onOpenHistory}
      >
        <History size={14} />
        历史
      </button>

      <button
        className={`notes-outline-toggle${showOutline ? ' active' : ''}`}
        data-testid="notes-outline-toggle"
        title={showOutline ? '隐藏大纲' : '显示大纲'}
        onClick={onToggleOutline}
      >
        <ListTree size={14} />
        大纲
      </button>

      <span className="notes-save" data-testid="notes-save-status">
        {statusText}
      </span>
      {status === 'error' && (
        <button
          className="notes-retry"
          data-testid="notes-retry"
          onClick={onRetry}
        >
          重试保存
        </button>
      )}

      {confirmDelete ? (
        <span className="notes-confirm">
          确定删除？
          <button data-testid="notes-delete-confirm" onClick={onConfirmDelete}>
            删除
          </button>
          <button onClick={onCancelDelete}>取消</button>
        </span>
      ) : (
        <button
          className="notes-delete"
          data-testid="notes-delete"
          onClick={onDelete}
        >
          删除
        </button>
      )}
    </div>
  );
}
