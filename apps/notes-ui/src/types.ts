export interface NoteSummary {
  id: string;
  title: string;
  tags: string[];
  created: string;
  updated: string;
  excerpt: string;
  properties: Record<string, string>;
}

export interface Note extends NoteSummary {
  body: string;
}

export interface NoteLink {
  title: string;
  id: string | null;
  ambiguous: boolean;
}

export interface NoteLinks {
  outgoing: NoteLink[];
  backlinks: NoteSummary[];
  mentions: NoteSummary[];
}

export interface HistorySnapshot {
  id: string;
  savedAt: string;
  size: number;
}

export interface NoteTemplate {
  id: string;
  name: string;
  body: string;
  created: string;
  updated: string;
}

export interface NoteTask {
  noteId: string;
  noteTitle: string;
  index: number;
  text: string;
  done: boolean;
}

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
  thumbUrl?: string;
  duration?: number;
}
