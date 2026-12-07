import { useEffect, useState } from 'react';
import { Clapperboard, Image as ImageIcon } from 'lucide-react';
import { invoke } from './rpc';
import type { MediaAsset, MediaKind } from './types';

interface MediaPickerProps {
  onClose: () => void;
  onInsert: (asset: MediaAsset) => void;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function MediaPicker({ onClose, onInsert }: MediaPickerProps) {
  const [kind, setKind] = useState<MediaKind>('image');
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void invoke<{ assets: MediaAsset[] }>('media.search', {
        kind,
        query: query.trim() || undefined,
      })
        .then((result) => {
          if (!cancelled) {
            setAssets(result?.assets ?? []);
            setError('');
          }
        })
        .catch((loadError) => {
          if (!cancelled) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : String(loadError),
            );
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, query]);

  return (
    <div
      className="notes-picker"
      data-testid="media-picker"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="notes-picker-panel">
        <header className="notes-picker-head">
          <div className="notes-picker-tabs">
            <button
              className={kind === 'image' ? 'active' : ''}
              data-testid="media-picker-tab-image"
              onClick={() => setKind('image')}
            >
              <ImageIcon size={14} />
              图片
            </button>
            <button
              className={kind === 'video' ? 'active' : ''}
              data-testid="media-picker-tab-video"
              onClick={() => setKind('video')}
            >
              <Clapperboard size={14} />
              视频
            </button>
          </div>
          <input
            className="notes-picker-search"
            data-testid="media-picker-search"
            placeholder="搜索媒体…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            className="notes-picker-close"
            data-testid="media-picker-close"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {error && <p className="notes-picker-error">{error}</p>}

        {assets.length === 0 ? (
          <p className="notes-picker-empty" data-testid="media-picker-empty">
            {kind === 'image' ? '图片库里还没有图片' : '视频库里还没有视频'}
          </p>
        ) : (
          <div className="notes-picker-grid">
            {assets.map((asset) => (
              <button
                key={asset.id}
                className="notes-picker-item"
                data-testid={`media-picker-item-${asset.id}`}
                title={asset.title}
                onClick={() => onInsert(asset)}
              >
                {asset.kind === 'video' ? (
                  <span className="notes-picker-video">
                    {asset.thumbUrl ? (
                      <img
                        src={asset.thumbUrl}
                        alt={asset.title}
                        loading="lazy"
                      />
                    ) : (
                      '▶'
                    )}
                  </span>
                ) : (
                  <img
                    src={asset.thumbUrl ?? asset.url}
                    alt={asset.title}
                    loading="lazy"
                  />
                )}
                <strong>{asset.title}</strong>
                <small>{formatSize(asset.size)}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
