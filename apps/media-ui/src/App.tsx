import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import { BatchBar } from './BatchBar';
import { Lightbox } from './Lightbox';
import { MediaDetail } from './MediaDetail';
import { MediaGrid } from './MediaGrid';
import { MediaTabs } from './MediaTabs';
import { MediaToolbar } from './MediaToolbar';
import { invoke } from './rpc';
import { TagManager } from './TagManager';
import { importMediaFiles } from './media-import';
import { sortAssets, type SortKey } from './media-sort';
import { splitIntoChunks } from './media-chunks';
import { errorMessage } from './media-utils';
import type { MediaAsset, MediaKind } from './types';

export default function App() {
  const [kind, setKind] = useState<MediaKind>('image');
  const isVideo = kind === 'video';
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [tagOptions, setTagOptions] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [selected, setSelected] = useState<MediaAsset | null>(null);
  const [status, setStatus] = useState('正在加载…');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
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
  const tagsSeqRef = useRef(0);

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
    const seq = ++tagsSeqRef.current;
    try {
      const result = await invoke<{
        tags: Array<{ tag: string; count: number }>;
      }>('media.tags', { action: 'summary', kind });
      // 快速切标签时只采纳当前类型的结果
      if (seq !== tagsSeqRef.current) return;
      setTagOptions(
        (result?.tags ?? [])
          .map((item) => item.tag)
          .sort((a, b) => a.localeCompare(b)),
      );
    } catch {
      // 标签加载失败不影响主列表
    }
  }, [kind]);

  const loadAssets = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError('');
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
    } catch (loadErr) {
      if (seq !== loadSeqRef.current) return;
      setLoadError(errorMessage(loadErr));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [kind, query, tagFilter, favoriteOnly]);

  useEffect(() => {
    void loadTags();
  }, [loadTags]);

  useEffect(() => {
    const timer = setTimeout(() => void loadAssets(), 200);
    return () => clearTimeout(timer);
  }, [loadAssets]);

  function changeKind(next: MediaKind): void {
    if (next === kind) return;
    // 让在途的旧库请求失效，避免切标签后闪现另一类内容
    loadSeqRef.current += 1;
    setKind(next);
    setAssets([]);
    setSelected(null);
    setLightboxId(null);
    setTagManagerOpen(false);
    setSelectionMode(false);
    setSelectedIds(new Set());
    setTagOptions([]);
    setQuery('');
    setTagFilter('');
    setFavoriteOnly(false);
    setError('');
    setLoadError('');
    setLoading(true);
    setStatus('正在加载…');
  }

  async function importFiles(files: File[]): Promise<void> {
    setImporting(true);
    setError('');
    const outcome = await importMediaFiles(files, kind, (name, percent) =>
      setStatus(`正在导入 ${name}… ${percent}%`),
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
      // 宿主单次上限 500，超出时按块提交；单块失败不放弃其余块
      let blockedCount = 0;
      let failedCount = 0;
      for (const chunk of splitIntoChunks(ids, 500)) {
        try {
          const result = await invoke<{
            updated: number;
            blocked: Array<{ id: string; notes: number }>;
          }>('media.batch', { ids: chunk, action, tag });
          blockedCount += result?.blocked?.length ?? 0;
        } catch {
          failedCount += chunk.length;
        }
      }
      if (action === 'delete') {
        setSelected((current) =>
          current && ids.includes(current.id) ? null : current,
        );
      }
      setSelectedIds(new Set());
      await Promise.all([loadAssets(), loadTags()]).catch(() => {});
      const messages: string[] = [];
      if (blockedCount > 0) {
        messages.push(`有 ${blockedCount} 项被笔记引用，未删除`);
      }
      if (failedCount > 0) {
        messages.push(`${failedCount} 项操作失败，请重试`);
      }
      if (messages.length > 0) setError(messages.join('；'));
    } catch (batchError) {
      setError(errorMessage(batchError));
      await Promise.all([loadAssets(), loadTags()]).catch(() => {});
    } finally {
      setBatchBusy(false);
    }
  }

  const lightboxIndex = lightboxId
    ? sortedAssets.findIndex((asset) => asset.id === lightboxId)
    : -1;

  return (
    <div
      className={`media-app${dragging ? ' dragging' : ''}${
        isVideo ? ' video-mode' : ''
      }`}
      data-testid="media-library"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <MediaTabs kind={kind} onChange={changeKind} />
      <MediaToolbar
        isVideo={isVideo}
        status={status}
        query={query}
        onQueryChange={setQuery}
        sort={sort}
        onSortChange={setSort}
        tagOptions={tagOptions}
        tagFilter={tagFilter}
        onTagFilterChange={setTagFilter}
        favoriteOnly={favoriteOnly}
        onToggleFavorite={() => setFavoriteOnly((current) => !current)}
        selectionMode={selectionMode}
        onToggleSelection={toggleSelectionMode}
        onManageTags={() => setTagManagerOpen(true)}
        onRefresh={() => {
          void loadAssets();
          void loadTags();
        }}
        importing={importing}
        onFilesChosen={onFilesChosen}
        fileInputRef={fileInputRef}
      />

      {(error || loadError) && (
        <p className="media-error">{error || loadError}</p>
      )}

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
        loading ? (
          <div className="media-empty" data-testid="media-loading">
            <p>正在加载…</p>
          </div>
        ) : loadError ? (
          <div className="media-empty" data-testid="media-load-error">
            <p>加载失败，请重试</p>
            <button className="media-primary" onClick={() => void loadAssets()}>
              重试
            </button>
          </div>
        ) : query.trim() || tagFilter || favoriteOnly ? (
          <div className="media-empty" data-testid="media-no-result">
            <p>没有匹配的媒体</p>
            <button
              className="media-primary"
              onClick={() => {
                setQuery('');
                setTagFilter('');
                setFavoriteOnly(false);
              }}
            >
              清除筛选
            </button>
          </div>
        ) : (
          <div className="media-empty" data-testid="media-empty">
            <p>{isVideo ? '还没有视频' : '还没有图片'}</p>
            <button
              className="media-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              {isVideo ? '导入第一段视频' : '导入第一张图片'}
            </button>
            <small>
              {isVideo ? '也可以把视频拖进窗口' : '也可以把图片拖进窗口，或粘贴截图'}
            </small>
          </div>
        )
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
