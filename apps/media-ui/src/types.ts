export type MediaKind = 'image' | 'video';

export interface MediaAsset {
  id: string;
  kind: MediaKind;
  title: string;
  originalName: string;
  mime: string;
  size: number;
  sha256: string;
  created: string;
  tags: string[];
  favorite: boolean;
  url: string;
}

export interface MediaUsageNote {
  id: string;
  title: string;
}
