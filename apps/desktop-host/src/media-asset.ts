import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type SqliteDatabase } from '@workbench/storage';
import {
  rowToAsset,
  safeFilename,
  type AssetRow,
  type MediaAsset,
  type MediaKind,
} from './media-format';

const MAX_THUMB_BYTES = 5 * 1024 * 1024;

export interface AssetContext {
  db: SqliteDatabase;
  root: string;
}

export function findExisting(
  db: SqliteDatabase,
  sha256: string,
  kind: MediaKind,
): MediaAsset | undefined {
  const row = db
    .prepare('SELECT * FROM assets WHERE sha256 = ? AND kind = ? LIMIT 1')
    .get(sha256, kind) as AssetRow | undefined;
  return row ? rowToAsset(row) : undefined;
}

async function writeThumb(
  root: string,
  kind: MediaKind,
  id: string,
  thumb?: string,
): Promise<string | null> {
  if (!thumb) return null;
  try {
    const base64 = thumb.replace(/^data:[^;]+;base64,/, '');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length === 0 || bytes.length > MAX_THUMB_BYTES) {
      console.warn('[media-store] 忽略了无效缩略图');
      return null;
    }
    const relative = path.join(
      'thumbs',
      kind === 'image' ? 'images' : 'videos',
      `${id}.jpg`,
    );
    await atomicWriteFile(path.join(root, relative), bytes);
    return relative;
  } catch (error) {
    console.warn('[media-store] 缩略图写入失败:', error);
    return null;
  }
}

export interface CreateAssetInput {
  kind: MediaKind;
  name: string;
  mime: string;
  extension: string;
  title?: string;
  thumb?: string;
  duration?: number;
  size: number;
  sha256: string;
  write: (file: string) => Promise<void>;
}

export async function createAsset(
  ctx: AssetContext,
  input: CreateAssetInput,
): Promise<MediaAsset> {
  const { db, root } = ctx;
  const id = randomUUID();
  const now = new Date();
  const folder = path.join(
    input.kind === 'image' ? 'images' : 'videos',
    String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'),
  );
  const relative = path.join(
    folder,
    `${id}-${safeFilename(input.name, input.extension)}`,
  );
  const file = path.join(root, relative);
  await input.write(file);

  const thumbPath = await writeThumb(root, input.kind, id, input.thumb);
  const duration =
    typeof input.duration === 'number' &&
    Number.isFinite(input.duration) &&
    input.duration > 0
      ? input.duration
      : null;

  const title =
    input.title?.trim() ||
    path.basename(input.name, path.extname(input.name)).trim() ||
    '媒体';
  const created = now.toISOString();

  try {
    db.prepare(
      `INSERT INTO assets
        (id, kind, title, original_name, relative_path, mime, size, sha256, created, tags, favorite, thumb_path, duration)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.kind,
      title,
      input.name,
      relative,
      input.mime,
      input.size,
      input.sha256,
      created,
      '[]',
      0,
      thumbPath,
      duration,
    );
  } catch (error) {
    // 入库失败时清掉刚写入的文件，避免留下孤儿
    await fs.rm(file, { force: true }).catch(() => {});
    if (thumbPath) {
      await fs
        .rm(path.join(root, thumbPath), { force: true })
        .catch(() => {});
    }
    // 并发导入相同内容会撞 (sha256, kind) 唯一索引，复用已存在的那条
    try {
      const existing = findExisting(db, input.sha256, input.kind);
      if (existing) return existing;
    } catch {
      // 查询也失败时保留原始错误
    }
    throw error;
  }

  return rowToAsset({
    id,
    kind: input.kind,
    title,
    original_name: input.name,
    relative_path: relative,
    mime: input.mime,
    size: input.size,
    sha256: input.sha256,
    created,
    tags: '[]',
    favorite: 0,
    thumb_path: thumbPath,
    duration,
  });
}
