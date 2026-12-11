import { Clapperboard, Image as ImageIcon } from 'lucide-react';
import type { MediaKind } from './types';

interface MediaTabsProps {
  kind: MediaKind;
  onChange: (kind: MediaKind) => void;
}

const TABS: Array<{ kind: MediaKind; label: string; testId: string }> = [
  { kind: 'image', label: '图片', testId: 'media-tab-images' },
  { kind: 'video', label: '视频', testId: 'media-tab-videos' },
];

export function MediaTabs({ kind, onChange }: MediaTabsProps) {
  return (
    <div className="media-tabs" role="tablist" aria-label="媒体类型">
      {TABS.map((tab) => {
        const Icon = tab.kind === 'video' ? Clapperboard : ImageIcon;
        const active = tab.kind === kind;
        return (
          <button
            key={tab.kind}
            type="button"
            role="tab"
            aria-selected={active}
            className={`media-tab${active ? ' active' : ''}`}
            data-testid={tab.testId}
            onClick={() => onChange(tab.kind)}
          >
            <Icon size={15} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
