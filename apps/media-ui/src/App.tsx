import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  Clapperboard,
  Image as ImageIcon,
  ListChecks,
  RefreshCw,
  Star,
  Tags,
  Upload,
} from 'lucide-react';
import { BatchBar } from './BatchBar';
import { Lightbox } from './Lightbox';
import { MediaDetail } from './MediaDetail';
import { MediaGrid } from './MediaGrid';
import { invoke } from './rpc';
import { TagManager } from './TagManager';
import { importMediaFiles } from './media-import';
import { sortAssets, type SortKey } from './media-sort';
import { splitIntoChunks } from './media-chunks';
import { errorMessage } from './media-utils';
import type { MediaAsset, MediaKind } from './types';

const kind: MediaKind =
  import.meta.env.MODE === 'video' ? 'video' : 'image';
const isVideo = kind === 'video';

export default function App() {
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const [status, setStatus] = useState('正在加载…');
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sort, setSort] = useState<SortKey>('created-desc');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadSeqRef = useRef(0);

  const sortedAssets = useMemo(() => sortAssets(assets, sort), [assets, sort]);

  // 筛选/搜索变化后选区只保留当前可见项，避免批量操作命中隐藏项
  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current;
      const visible = new Set(sortedAssets.map((asset) => asset.id));
      const next = new Set([...current].filter((id) => visible.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [sortedAssets]);

  const loadTags = useCallback(async () => {
    try {
      const result = await invoke<{
        tags: Array<{ tag: string; count: number }>;
      }>('media.tags', { action: 'summary', kind });
      setTagOptions(
        (result?.tags ?? [])
          .map((item) => item.tag)
          .sort((a, b) => a.localeCompare(b)),
      );
    } catch {
      // 标签加载失败不影响主列表
    }
  }, []);

  const loadAssets = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const result = await invoke<{ assets: MediaAsset[] }>('media.search', {
        kind,
        query: query.trim() || undefined,
        tag: tagFilter || undefined,
        favorite: favoriteOnly || undefined,
      });
      // 快速切换筛选时只采纳最后一次请求的结果
      if (seq !== loadSeqRef.current) return;
      const list = result?.assets ?? [];
      setAssets(list);
      setStatus(`共 ${list.length} ${isVideo ? '段视频' : '张图片'}`);
      setError('');
    } catch (loadError) {
      if (seq !== loadSeqRef.current) return;
      setError(errorMessage(loadError));
    }
  }, [query, tagFilter, favoriteOnly]);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAssets(), 200);
    return () => clearTimeout(timer);
  }, [loadAssets]);

  async function importFiles(files: File[]): Promise<void> {
    setImporting(true);
    setError('');
    const outcome = await importMediaFiles(files, kind, (name) =>
      setStatus(`正在导入 ${name}…`),
    );
    setImporting(false);
    if (outcome.rejected) {
      setError(isVideo ? '没有可导入的视频文件' : '没有可导入的图片文件');
      return;
    }
    setStatus(`已导入 ${outcome.imported} ${isVideo ? '段视频' : '张图片'}`);
    if (outcome.failures.length > 0) setError(outcome.failures.join('；'));
    await Promise.all([loadAssets(), loadTags()]);
  }

  function onFilesChosen(event: ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length > 0) void importFiles(files);
  }

  function onDrop(event: DragEvent): void {
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (files.length > 0) void importFiles(files);
  }

  function onUpdated(updated: MediaAsset): void {
    setAssets((current) =>
      current.map((asset) => (asset.id === updated.id ? updated : asset)),
    );
    setSelected((current) =>
      current && current.id === updated.id ? updated : current,
    );
    void loadTags();
  }

  function onDeleted(id: string): void {
    setAssets((current) => current.filter((asset) => asset.id !== id));
    setSelected((current) => (current?.id === id ? null : current));
    void loadTags();
    setStatus('已删除');
  }

  function toggleSelectionMode(): void {
    setSelectionMode((current) => {
      const next = !current;
      if (!next) setSelectedIds(new Set());
      return next;
    });
  }

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // 保持回调引用稳定，让 MediaGrid 的 memo 能生效
  const onSelectAsset = useCallback(
    (asset: MediaAsset) => {
      if (selectionMode) toggleSelected(asset.id);
      else setSelected(asset);
    },
    [selectionMode, toggleSelected],
  );

  function selectAll(): void {
    setSelectedIds(new Set(sortedAssets.map((asset) => asset.id)));
  }

  async function runBatch(
    action: 'addTag' | 'removeTag' | 'favorite' | 'unfavorite' | 'delete',
    tag?: string,
  ): Promise<void> {
    const ids = [...selectedIds];
    if (ids.length === 0 || batchBusy) return;
    setBatchBusy(true);
    setError('');
    try {
      // 宿主单次上限 500，超出时按块提交并汇总被引用项
      let blockedCount = 0;
      for (const chunk of splitIntoChunks(ids, 500)) {
        const result = await invoke<{
          updated: number;
          blocked: Array<{ id: string; notes: number }>;
        }>('media.batch', { ids: chunk, action, tag });
        blockedCount += result?.blocked?.length ?? 0;
      }
      if (action === 'delete') {
        setSelected((current) =>
          current && ids.includes(current.id) ? null : current,
        );
      }
      setSelectedIds(new Set());
      await Promise.all([loadAssets(), loadTags()]);
      if (blockedCount > 0) {
        setError(`有 ${blockedCount} 项被笔记引用，未删除`);
      }
    } catch (batchError) {
      setError(errorMessage(batchError));
    } finally {
      setBatchBusy(false);
    }
  }

  const lightboxIndex = lightboxId
    ? sortedAssets.findIndex((asset) => asset.id === lightboxId)
    : -1;

  return (
    <div
      className={`media-app${dragging ? ' dragging' : ''}`}
      data-testid="media-library"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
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
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="media-filter"
            data-testid="media-sort"
            title="排序"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortKey)}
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
            onChange={(event) => setTagFilter(event.target.value)}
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
            onClick={() => setFavoriteOnly((current) => !current)}
          >
            <Star size={15} />
          </button>
          <button
            className={`media-favorite-filter${selectionMode ? ' active' : ''}`}
            data-testid="media-select-toggle"
            title="批量选择"
            onClick={toggleSelectionMode}
          >
            <ListChecks size={15} />
          </button>
          <button
            className="media-refresh"
            data-testid="media-tags-manage"
            title="标签管理"
            onClick={() => setTagManagerOpen(true)}
          >
            <Tags size={15} />
          </button>
          <button
            className="media-refresh"
            data-testid="media-refresh"
            title="刷新"
            onClick={() => {
              void loadAssets();
              void loadTags();
            }}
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

      {error && <p className="media-error">{error}</p>}

      {selectionMode && (
        <BatchBar
          count={selectedIds.size}
          total={sortedAssets.length}
          busy={batchBusy}
          onSelectAll={selectAll}
          onClear={() => setSelectedIds(new Set())}
          onAddTag={(tag) => void runBatch('addTag', tag)}
          onFavorite={() => void runBatch('favorite')}
          onUnfavorite={() => void runBatch('unfavorite')}
          onDelete={() => void runBatch('delete')}
          onExit={() => {
            setSelectionMode(false);
            setSelectedIds(new Set());
          }}
        />
      )}

      {assets.length === 0 ? (
        <div className="media-empty" data-testid="media-empty">
          <p>{isVideo ? '还没有视频' : '还没有图片'}</p>
          <button
            className="media-primary"
            onClick={() => fileInputRef.current?.click()}
          >
            {isVideo ? '导入第一段视频' : '导入第一张图片'}
          </button>
          <small>{isVideo ? '也可以把视频拖进窗口' : '也可以把图片拖进窗口，或粘贴截图'}</small>
        </div>
      ) : (
        <MediaGrid
          assets={sortedAssets}
          selectionMode={selectionMode}
          selectedId={selected?.id ?? null}
          selectedIds={selectedIds}
          onSelect={onSelectAsset}
        />
      )}

      {selected && (
        <MediaDetail
          asset={selected}
          onClose={() => setSelected(null)}
          onUpdated={onUpdated}
          onDeleted={onDeleted}
          onOpenLightbox={(id) => setLightboxId(id)}
          escEnabled={lightboxId === null}
        />
      )}

      {lightboxIndex >= 0 && (
        <Lightbox
          assets={sortedAssets}
          index={lightboxIndex}
          onClose={() => setLightboxId(null)}
          onNavigate={(index) =>
            setLightboxId(sortedAssets[index]?.id ?? null)
          }
        />
      )}

      {tagManagerOpen && (
        <TagManager
          kind={kind}
          onClose={() => setTagManagerOpen(false)}
          onChanged={() => {
            void loadAssets();
            void loadTags();
          }}
        />
      )}
    </div>
  );
}
