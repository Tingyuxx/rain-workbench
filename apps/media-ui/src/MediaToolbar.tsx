import type { ChangeEvent, RefObject } from 'react';
import {
  Clapperboard,
  Image as ImageIcon,
  ListChecks,
  RefreshCw,
  Star,
  Tags,
  Upload,
} from 'lucide-react';
import type { SortKey } from './media-sort';

interface MediaToolbarProps {
  isVideo: boolean;
  status: string;
  query: string;
  onQueryChange: (value: string) => void;
  sort: SortKey;
  onSortChange: (value: SortKey) => void;
  tagOptions: string[];
  tagFilter: string;
  onTagFilterChange: (value: string) => void;
  favoriteOnly: boolean;
  onToggleFavorite: () => void;
  selectionMode: boolean;
  onToggleSelection: () => void;
  onManageTags: () => void;
  onRefresh: () => void;
  importing: boolean;
  onFilesChosen: (event: ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: RefObject<HTMLInputElement | null>;
}

export function MediaToolbar({
  isVideo,
  status,
  query,
  onQueryChange,
  sort,
  onSortChange,
  tagOptions,
  tagFilter,
  onTagFilterChange,
  favoriteOnly,
  onToggleFavorite,
  selectionMode,
  onToggleSelection,
  onManageTags,
  onRefresh,
  importing,
  onFilesChosen,
  fileInputRef,
}: MediaToolbarProps) {
  return (
    <header className="media-header">
      <div className="media-heading">
        {isVideo ? <Clapperboard size={18} /> : <ImageIcon size={18} />}
        <h1>{isVideo ? '视频库' : '图片库'}</h1>
        <span className="media-status" data-testid="media-status">
          {status}
        </span>
      </div>
      <div className="media-actions">
        <input
          className="media-search"
          data-testid="media-search"
          placeholder="搜索标题、文件名、标签…"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        <select
          className="media-filter"
          data-testid="media-sort"
          title="排序"
          value={sort}
          onChange={(event) => onSortChange(event.target.value as SortKey)}
        >
          <option value="created-desc">最新导入</option>
          <option value="created-asc">最早导入</option>
          <option value="title-asc">名称 A→Z</option>
          <option value="title-desc">名称 Z→A</option>
          <option value="size-desc">大小从大到小</option>
          <option value="size-asc">大小从小到大</option>
        </select>
        <select
          className="media-filter"
          data-testid="media-tag-filter"
          value={tagFilter}
          onChange={(event) => onTagFilterChange(event.target.value)}
        >
          <option value="">全部标签</option>
          {tagOptions.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
        <button
          className={`media-favorite-filter${favoriteOnly ? ' active' : ''}`}
          data-testid="media-favorite-filter"
          title="只看收藏"
          aria-label="只看收藏"
          onClick={onToggleFavorite}
        >
          <Star size={15} />
        </button>
        <button
          className={`media-favorite-filter${selectionMode ? ' active' : ''}`}
          data-testid="media-select-toggle"
          title="批量选择"
          aria-label="批量选择"
          onClick={onToggleSelection}
        >
          <ListChecks size={15} />
        </button>
        <button
          className="media-refresh"
          data-testid="media-tags-manage"
          title="标签管理"
          aria-label="标签管理"
          onClick={onManageTags}
        >
          <Tags size={15} />
        </button>
        <button
          className="media-refresh"
          data-testid="media-refresh"
          title="刷新"
          aria-label="刷新"
          onClick={onRefresh}
        >
          <RefreshCw size={15} />
        </button>
        <label className={`media-import${importing ? ' busy' : ''}`}>
          <Upload size={14} />
          {importing ? '导入中…' : isVideo ? '导入视频' : '导入图片'}
          <input
            ref={fileInputRef}
            type="file"
            accept={isVideo ? 'video/*' : 'image/*'}
            multiple
            data-testid="media-import"
            onChange={onFilesChosen}
          />
        </label>
      </div>
    </header>
  );
}
