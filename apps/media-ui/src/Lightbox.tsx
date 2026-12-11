import { useEffect } from 'react';
import type { MediaAsset } from './types';

interface LightboxProps {
  assets: MediaAsset[];
  index: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
}

export function Lightbox({ assets, index, onClose, onNavigate }: LightboxProps) {
  const asset = assets[index];

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (assets.length < 2) return;
      if (event.key === 'ArrowLeft') {
        onNavigate((index - 1 + assets.length) % assets.length);
      } else if (event.key === 'ArrowRight') {
        onNavigate((index + 1) % assets.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [assets.length, index, onClose, onNavigate]);

  if (!asset) return null;

  const goPrev = (): void =>
    onNavigate((index - 1 + assets.length) % assets.length);
  const goNext = (): void => onNavigate((index + 1) % assets.length);

  return (
    <div
      className="media-lightbox"
      data-testid="media-lightbox"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        className="media-lightbox-close"
        data-testid="media-lightbox-close"
        title="关闭"
        aria-label="关闭"
        onClick={onClose}
      >
        ×
      </button>
      {assets.length > 1 && (
        <button
          className="media-lightbox-nav prev"
          data-testid="media-lightbox-prev"
          title="上一张"
          aria-label="上一张"
          onClick={goPrev}
        >
          ‹
        </button>
      )}
      <div className="media-lightbox-body">
        {asset.kind === 'video' ? (
          <video
            className="media-lightbox-video"
            data-testid="media-lightbox-video"
            src={asset.url}
            controls
          />
        ) : (
          <img
            className="media-lightbox-image"
            data-testid="media-lightbox-image"
            src={asset.url}
            alt={asset.title}
          />
        )}
      </div>
      {assets.length > 1 && (
        <button
          className="media-lightbox-nav next"
          data-testid="media-lightbox-next"
          title="下一张"
          aria-label="下一张"
          onClick={goNext}
        >
          ›
        </button>
      )}
      <div className="media-lightbox-meta" data-testid="media-lightbox-meta">
        {asset.title} · {index + 1}/{assets.length}
      </div>
    </div>
  );
}
