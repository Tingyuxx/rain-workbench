import { memo } from 'react';
import { formatSize } from './media-utils';
import { VideoPreview } from './VideoPreview';
import type { MediaAsset } from './types';

interface MediaGridProps {
  assets: MediaAsset[];
  selectionMode: boolean;
  selectedId: string | null;
  selectedIds: Set<string>;
  onSelect: (asset: MediaAsset) => void;
}

export const MediaGrid = memo(function MediaGrid({
  assets,
  selectionMode,
  selectedId,
  selectedIds,
  onSelect,
}: MediaGridProps) {
  return (
    <div className="media-grid" data-testid="media-grid">
      {assets.map((asset) => {
        const checked = selectedIds.has(asset.id);
        return (
          <button
            key={asset.id}
            className={`media-card${selectionMode ? ' selectable' : ''}${
              checked ? ' checked' : ''
            }${!selectionMode && selectedId === asset.id ? ' selected' : ''}`}
            data-testid={`media-card-${asset.id}`}
            onClick={() => onSelect(asset)}
          >
            {selectionMode && (
              <span className="media-card-check">{checked ? '✓' : ''}</span>
            )}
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
        );
      })}
    </div>
  );
});
