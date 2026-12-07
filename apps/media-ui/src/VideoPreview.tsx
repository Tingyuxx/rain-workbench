import { useState } from 'react';
import { formatDuration } from './media-utils';
import type { MediaAsset } from './types';

export function VideoPreview({ asset }: { asset: MediaAsset }) {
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
