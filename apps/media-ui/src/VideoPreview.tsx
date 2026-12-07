import { memo, useEffect, useRef, useState } from 'react';
import { formatDuration } from './media-utils';
import type { MediaAsset } from './types';

export const VideoPreview = memo(function VideoPreview({
  asset,
}: {
  asset: MediaAsset;
}) {
  const [duration, setDuration] = useState(asset.duration ?? 0);
  const containerRef = useRef<HTMLSpanElement>(null);
  const [enteredView, setEnteredView] = useState(Boolean(asset.thumbUrl));

  useEffect(() => {
    // 有缩略图直接展示；没有缩略图的视频等滚动到附近再加载元数据
    if (asset.thumbUrl || enteredView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setEnteredView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setEnteredView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [asset.thumbUrl, enteredView]);

  return (
    <span className="media-video-thumb" ref={containerRef}>
      {asset.thumbUrl ? (
        <img
          className="media-thumb"
          src={asset.thumbUrl}
          alt={asset.title}
          loading="lazy"
        />
      ) : enteredView ? (
        <video
          src={asset.url}
          preload="metadata"
          muted
          playsInline
          onLoadedMetadata={(event) =>
            setDuration(event.currentTarget.duration)
          }
        />
      ) : null}
      <span className="media-play">▶</span>
      {duration > 0 && (
        <span className="media-duration">{formatDuration(duration)}</span>
      )}
    </span>
  );
});
