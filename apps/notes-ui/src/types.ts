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
