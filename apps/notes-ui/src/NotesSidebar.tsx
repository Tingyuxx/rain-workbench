import { memo } from 'react';
import { formatTime } from './notes-utils';
import { TasksPanel } from './TasksPanel';
import type { NoteSummary, NoteTask } from './types';

interface NotesSidebarProps {
  notes: NoteSummary[];
  allTags: string[];
  propertyKeys: string[];
  dataDir: string;
  loading: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  tagFilter: string;
  onTagFilter: (value: string) => void;
  propertyKey: string;
  onPropertyKey: (value: string) => void;
  propertyValue: string;
  onPropertyValue: (value: string) => void;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onNewFromTemplate: () => void;
  onManageTemplates: () => void;
  onOpenDatabase: () => void;
  onToday: () => void;
  tasks: NoteTask[];
  onToggleTask: (task: NoteTask) => void;
  onOpenTaskNote: (id: string) => void;
}

export const NotesSidebar = memo(function NotesSidebar({
  notes,
  allTags,
  propertyKeys,
  dataDir,
  loading,
  query,
  onQueryChange,
  tagFilter,
  onTagFilter,
  propertyKey,
  onPropertyKey,
  propertyValue,
  onPropertyValue,
  activeId,
  onSelect,
  onNew,
  onNewFromTemplate,
  onManageTemplates,
  onOpenDatabase,
  onToday,
  tasks,
  onToggleTask,
  onOpenTaskNote,
}: NotesSidebarProps) {
  const filtering = Boolean(
    query.trim() || tagFilter || propertyKey || propertyValue.trim(),
  );
  function clearFilters(): void {
    onQueryChange('');
    onTagFilter('');
    onPropertyKey('');
    onPropertyValue('');
  }

  return (
    <aside className="notes-sidebar">
      <div className="notes-sidebar-head">
        <div className="notes-new-row">
          <button className="notes-new" data-testid="notes-new" onClick={onNew}>
            + 新建笔记
          </button>
          <button
            className="notes-tool-button"
            data-testid="notes-new-template"
            title="从模板新建"
            onClick={onNewFromTemplate}
          >
            从模板
          </button>
          <button
            className="notes-tool-button"
            data-testid="notes-template-manage"
            title="管理模板"
            onClick={onManageTemplates}
          >
            模板
          </button>
          <button
            className="notes-tool-button"
            data-testid="notes-database-open"
            title="表格 / 看板视图"
            onClick={onOpenDatabase}
          >
            视图
          </button>
          <button
            className="notes-tool-button"
            data-testid="notes-today"
            title="打开今天的日记"
            onClick={onToday}
          >
            今天
          </button>
        </div>

        <input
          className="notes-search"
          data-testid="notes-search"
          placeholder="搜索：词 tag:标签 title:词 -排除 /正则/"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />

        <div className="notes-filter-row">
          <select
            className="notes-tag-filter"
            data-testid="notes-tag-filter"
            value={tagFilter}
            onChange={(event) => onTagFilter(event.target.value)}
          >
            <option value="">全部标签</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>

          <select
            className="notes-tag-filter"
            data-testid="notes-property-filter-key"
            value={propertyKey}
            onChange={(event) => onPropertyKey(event.target.value)}
          >
            <option value="">全部属性</option>
            {propertyKeys.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </div>

        {propertyKey && (
          <input
            className="notes-search"
            data-testid="notes-property-filter-value"
            placeholder={`筛选 ${propertyKey} 的值…`}
            value={propertyValue}
            onChange={(event) => onPropertyValue(event.target.value)}
          />
        )}
      </div>

      <div className="notes-list">
        {loading ? (
          <p className="notes-empty">正在加载…</p>
        ) : notes.length === 0 ? (
          <div className="notes-empty">
            <p>{filtering ? '没有匹配的笔记' : '还没有笔记'}</p>
            {filtering && (
              <button
                className="notes-clear-filter"
                data-testid="notes-clear-filter"
                onClick={clearFilters}
              >
                清除筛选
              </button>
            )}
          </div>
        ) : (
          notes.map((note) => (
            <button
              key={note.id}
              className={`note-item${note.id === activeId ? ' active' : ''}`}
              data-testid={`note-item-${note.id}`}
              onClick={() => onSelect(note.id)}
            >
              <span className="note-item-title">{note.title}</span>
              {note.tags.length > 0 && (
                <span className="note-item-tags">{note.tags.join(' · ')}</span>
              )}
              <span className="note-item-meta">
                {formatTime(note.updated)}
                {note.excerpt ? ` · ${note.excerpt}` : ''}
              </span>
            </button>
          ))
        )}
      </div>

      <TasksPanel
        tasks={tasks}
        onToggle={onToggleTask}
        onOpenNote={onOpenTaskNote}
      />

      {dataDir && (
        <p className="notes-data-dir" title={dataDir}>
          数据目录：{dataDir}
        </p>
      )}
    </aside>
  );
});
