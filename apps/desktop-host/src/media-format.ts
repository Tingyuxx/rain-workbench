import path from 'node:path';
import { z } from 'zod';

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

export interface MediaUsageNote {
  id: string;
  title: string;
}

export interface AssetRow {
  id: string;
  kind: MediaKind;
  title: string;
  original_name: string;
  relative_path: string;
  mime: string;
  size: number;
  sha256: string;
  created: string;
  tags: string;
  favorite: number;
  thumb_path: string | null;
  duration: number | null;
}

/** 单个媒体文件上限 */
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;
// 单文件 base64 上限，对应 200MB 二进制（含 padding 的 4*ceil(n/3)）
const MAX_IMPORT_BASE64 = 4 * Math.ceil(MAX_MEDIA_BYTES / 3);

export const importSchema = z.object({
  kind: z.enum(['image', 'video']),
  name: z.string().min(1).max(200),
  mime: z.string().min(1).max(100),
  title: z.string().max(200).optional(),
  data: z.string().min(1).max(MAX_IMPORT_BASE64),
  thumb: z.string().max(8 * 1024 * 1024).optional(),
  duration: z.number().finite().nonnegative().optional(),
});

// 分片导入：单块 base64 上限 6MB，对应约 4MB 二进制
const MAX_CHUNK_BASE64 = 6 * 1024 * 1024;

export const importBeginSchema = z.object({
  kind: z.enum(['image', 'video']),
  name: z.string().min(1).max(200),
  mime: z.string().min(1).max(100),
  title: z.string().max(200).optional(),
});

export const importChunkSchema = z.object({
  uploadId: z.string().min(1).max(64),
  data: z.string().min(1).max(MAX_CHUNK_BASE64),
});

export const importFinishSchema = z.object({
  uploadId: z.string().min(1).max(64),
  thumb: z.string().max(8 * 1024 * 1024).optional(),
  duration: z.number().finite().nonnegative().optional(),
});

export const importAbortSchema = z.object({
  uploadId: z.string().min(1).max(64),
});

export const listSchema = z.object({
  kind: z.enum(['image', 'video']).optional(),
});

export const searchSchema = z.object({
  kind: z.enum(['image', 'video']).optional(),
  query: z.string().max(200).optional(),
  tag: z.string().max(40).optional(),
  favorite: z.boolean().optional(),
});

export const updateSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(200).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  favorite: z.boolean().optional(),
});

export const deleteSchema = z.object({
  id: z.string().min(1).max(64),
  force: z.boolean().optional(),
});

export const mediaExtensions: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
  'video/x-m4v': '.m4v',
};

export function assetUrl(relativePath: string): string {
  const segments = relativePath
    .split(/[\\/]/)
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));
  return `workbench-media://asset/${segments.join('/')}`;
}

export function safeFilename(name: string, extension: string): string {
  const forbidden = '\\/:*?"<>|';
  const base = path
    .basename(name, path.extname(name))
    .split('')
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 32 && !forbidden.includes(char);
    })
    .join('')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 60);
  return `${base || 'media'}${extension}`;
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const value = tag.trim().slice(0, 40);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
    if (result.length >= 20) break;
  }
  return result;
}

export function parseTags(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((tag): tag is string => typeof tag === 'string');
  } catch {
    return [];
  }
}

export function rowToAsset(row: AssetRow): MediaAsset {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    originalName: row.original_name,
    mime: row.mime,
    size: row.size,
    sha256: row.sha256,
    created: row.created,
    tags: parseTags(row.tags),
    favorite: row.favorite === 1,
    url: assetUrl(row.relative_path),
    thumbUrl: row.thumb_path ? assetUrl(row.thumb_path) : undefined,
    duration:
      typeof row.duration === 'number' && row.duration > 0
        ? row.duration
        : undefined,
  };
}
