import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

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
  /** 文件以 `---` 开头但 YAML 无法解析时，保存时保持原文，避免 frontmatter 叠加。 */
  unparsedFrontmatter?: boolean;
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

export interface Frontmatter {
  title?: unknown;
  tags?: unknown;
  created?: unknown;
  updated?: unknown;
}

const noteIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const knownMetaKeys = ['title', 'tags', 'created', 'updated'] as const;

export const reservedMetaKeys = knownMetaKeys;

export function isScalarMetaValue(
  value: unknown,
): value is string | number | boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  );
}

const propertyKeyPattern = /^[\p{L}\p{N}_-]{1,40}$/u;

const dangerousPropertyKeys = new Set(['__proto__', 'constructor', 'prototype']);

export function isManagedPropertyKey(key: string): boolean {
  return (
    propertyKeyPattern.test(key) &&
    !dangerousPropertyKeys.has(key) &&
    !(reservedMetaKeys as readonly string[]).includes(key)
  );
}

// 只暴露可安全编辑的标量属性；异常键、超长值、数组/对象保留在文件里但不进入 UI
export function extractProperties(
  meta: Record<string, unknown>,
): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (Object.keys(properties).length >= 50) break;
    if (!isScalarMetaValue(value)) continue;
    if (!isManagedPropertyKey(key)) continue;
    const text = String(value);
    if (text.length > 1000) continue;
    properties[key] = text;
  }
  return properties;
}

export function isNoteId(id: unknown): id is string {
  return typeof id === 'string' && noteIdPattern.test(id);
}

export function splitFrontmatter(content: string): {
  meta: Frontmatter;
  body: string;
  unparsedFrontmatter: boolean;
} {
  // 去掉 UTF-8 BOM，否则首行 `---` 匹配失败
  const normalized =
    content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = normalized.split(/\r?\n/);
  const asBody = {
    meta: {},
    body: normalized,
    unparsedFrontmatter: false,
  };

  if (lines[0] !== '---') return asBody;

  const end = lines.findIndex((line, index) => index > 0 && line === '---');
  if (end === -1) return asBody;

  let parsed: unknown;
  try {
    parsed = parseYaml(lines.slice(1, end).join('\n'));
  } catch {
    // 解析失败时整体保留为正文，并标记原文，保存时不再叠加新 frontmatter
    return { ...asBody, unparsedFrontmatter: true };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...asBody, unparsedFrontmatter: true };
  }

  return {
    // 自定义属性也属于 frontmatter；不再要求必须含已知字段
    meta: parsed as Frontmatter,
    body: lines.slice(end + 1).join('\n').replace(/^\n/, ''),
    unparsedFrontmatter: false,
  };
}

export function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags = value
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean);
  return [...new Set(tags)].slice(0, 50);
}

export function normalizeDate(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : fallback;
}

export function titleFromBody(body: string, fallback: string): string {
  const heading = body.split(/\r?\n/).find((line) => /^#\s+/.test(line));
  return heading ? heading.replace(/^#\s+/, '').trim() : fallback;
}

const wikiLinkPattern = /\[\[([^[\]\n]{1,200})\]\]/g;

export function stripCodeFromBody(body: string): string {
  // 代码块与行内代码里的 [[...]] 只是示例，不算真实双链
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/(`+)[^\n]*?\1/g, ' ');
}

export function extractWikiTitles(body: string): string[] {
  const titles: string[] = [];
  const seen = new Set<string>();
  for (const match of stripCodeFromBody(body).matchAll(wikiLinkPattern)) {
    const title = match[1].trim();
    const key = normalizeTitle(title);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titles.push(title);
  }
  return titles;
}

export function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function excerptFromBody(body: string): string {
  return body
    .replace(/^#.*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function sortByUpdatedDesc<T extends { updated: string }>(
  notes: T[],
): T[] {
  return notes.sort(
    (a, b) =>
      (Date.parse(b.updated) || 0) - (Date.parse(a.updated) || 0) ||
      b.updated.localeCompare(a.updated),
  );
}

export function serializeNote(
  note: Note,
  extraMeta: Record<string, unknown> = {},
): string {
  // frontmatter 无法解析时保持原文，避免每次保存都把旧块复制进正文
  if (note.unparsedFrontmatter) {
    return `${note.body.trimEnd()}\n`;
  }

  const meta = {
    ...extraMeta,
    title: note.title,
    tags: note.tags,
    created: note.created,
    updated: note.updated,
  };

  return `---\n${stringifyYaml(meta).trimEnd()}\n---\n\n${note.body}`.trimEnd() + '\n';
}
