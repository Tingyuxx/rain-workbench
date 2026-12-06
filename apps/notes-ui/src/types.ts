export interface NoteSummary {
  id: string;
  title: string;
  tags: string[];
  created: string;
  updated: string;
  excerpt: string;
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
}
