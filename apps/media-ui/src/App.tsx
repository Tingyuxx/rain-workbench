import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  Clapperboard,
  Image as ImageIcon,
  RefreshCw,
  Star,
  Upload,
} from 'lucide-react';
import { MediaDetail } from './MediaDetail';
import { invoke } from './rpc';
import { createThumbnail } from './thumbnails';
import type { MediaAsset, MediaKind } from './types';

const kind: MediaKind =
  import.meta.env.MODE === 'video' ? 'video' : 'image';
const isVideo = kind === 'video';

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function VideoPreview({ asset }: { asset: MediaAsset }) {
  const [duration, setDuration] = useState(asset.duration ?? 0);
  return (
    <span className="media-video-thumb">
      {asset.thumbUrl ? (
        <img
          className="media-thumb"
          src={asset.thumbUrl}
          alt={asset.title}
          loading="lazy"
        />
      ) : (
        <video
          src={asset.url}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={(event) =>
            setDuration(event.currentTarget.duration)
          }
        />
      )}
      <span className="media-play">▶</span>
      {duration > 0 && (
        <span className="media-duration">{formatDuration(duration)}</span>
      )}
    </span>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('读取失败'));
    reader.readAsDataURL(file);
  });
}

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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadTags = useCallback(async () => {
    try {
      const result = await invoke<{ assets: MediaAsset[] }>('media.list', {
        kind,
      });
      const tags = new Set<string>();
      for (const asset of result?.assets ?? []) {
        for (const tag of asset.tags) tags.add(tag);
      }
      setTagOptions([...tags].sort((a, b) => a.localeCompare(b)));
    } catch {
      // 标签加载失败不影响主列表
    }
  }, []);

  const loadAssets = useCallback(async () => {
    try {
      const result = await invoke<{ assets: MediaAsset[] }>('media.search', {
        kind,
        query: query.trim() || undefined,
        tag: tagFilter || undefined,
        favorite: favoriteOnly || undefined,
      });
      const list = result?.assets ?? [];
      setAssets(list);
      setStatus(`共 ${list.length} ${isVideo ? '段视频' : '张图片'}`);
      setError('');
    } catch (loadError) {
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
    const mediaFiles = files.filter(
      (file) => !file.type || file.type.startsWith(`${kind}/`),
    );
    if (mediaFiles.length === 0) {
      setError(isVideo ? '没有可导入的视频文件' : '没有可导入的图片文件');
      return;
    }

    setImporting(true);
    setError('');
    let imported = 0;
    const failures: string[] = [];

    for (const file of mediaFiles) {
      setStatus(`正在导入 ${file.name}…`);
      try {
        const data = await readFile(file);
        const thumbnail = await createThumbnail(
          file,
          kind,
          kind === 'image' ? data : undefined,
        );
        await invoke('media.import', {
          kind,
          name: file.name,
          mime: file.type || (isVideo ? 'video/mp4' : 'image/png'),
          data,
          thumb: thumbnail.thumb,
          duration: thumbnail.duration,
        });
        imported += 1;
      } catch (importError) {
        failures.push(`${file.name}：${errorMessage(importError)}`);
      }
    }

    setImporting(false);
    setStatus(`已导入 ${imported} ${isVideo ? '段视频' : '张图片'}`);
    if (failures.length > 0) setError(failures.join('；'));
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
        <div className="media-grid" data-testid="media-grid">
          {assets.map((asset) => (
            <button
              key={asset.id}
              className={`media-card${
                selected?.id === asset.id ? ' selected' : ''
              }`}
              data-testid={`media-card-${asset.id}`}
              onClick={() => setSelected(asset)}
            >
              {asset.kind === 'video' ? (
                <VideoPreview asset={asset} />
              ) : (
                <img
                  className="media-thumb"
                  src={asset.thumbUrl ?? asset.url}
                  alt={asset.title}
                  loading="lazy"
                />
              )}
              {asset.favorite && <span className="media-card-star">★</span>}
              <span className="media-card-meta">
                <strong>{asset.title}</strong>
                <small>
                  {formatSize(asset.size)}
                  {asset.tags.length > 0 ? ` · ${asset.tags.join(' / ')}` : ''}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <MediaDetail
          asset={selected}
          onClose={() => setSelected(null)}
          onUpdated={onUpdated}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}
