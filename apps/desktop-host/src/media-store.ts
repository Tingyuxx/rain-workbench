import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Context } from 'cordis';
import { z } from 'zod';
import type { KernelPluginConfig } from '@workbench/kernel';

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
  url: string;
}

// 通过运行时内置模块加载，避免打包器把 node:sqlite 改写成第三方 sqlite
const sqlite = process.getBuiltinModule(
  'node:sqlite',
) as typeof import('node:sqlite');
type SqliteDatabase = InstanceType<typeof sqlite.DatabaseSync>;

const MAX_BYTES = 200 * 1024 * 1024;

const extensions: Record<string, string> = {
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

const importSchema = z.object({
  kind: z.enum(['image', 'video']),
  name: z.string().min(1).max(200),
  mime: z.string().min(1).max(100),
  title: z.string().max(200).optional(),
  data: z.string().min(1),
});

const listSchema = z.object({
  kind: z.enum(['image', 'video']).optional(),
});

const deleteSchema = z.object({ id: z.string().min(1).max(64) });

interface AssetRow {
  id: string;
  kind: MediaKind;
  title: string;
  original_name: string;
  relative_path: string;
  mime: string;
  size: number;
  sha256: string;
  created: string;
}

function assetUrl(relativePath: string): string {
  const segments = relativePath
    .split(/[\\/]/)
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment));
  return `workbench-media://asset/${segments.join('/')}`;
}

function safeFilename(name: string, extension: string): string {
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

function rowToAsset(row: AssetRow): MediaAsset {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    originalName: row.original_name,
    mime: row.mime,
    size: row.size,
    sha256: row.sha256,
    created: row.created,
    url: assetUrl(row.relative_path),
  };
}

export class MediaStore {
  private readonly root: string;
  private db: SqliteDatabase | null = null;

  constructor(dataDir: string) {
    this.root = path.join(dataDir, 'media');
  }

  get dataDir(): string {
    return this.root;
  }

  async init(): Promise<void> {
    if (this.db) return;
    await fs.mkdir(path.join(this.root, 'images'), { recursive: true });
    await fs.mkdir(path.join(this.root, 'videos'), { recursive: true });

    const db = new sqlite.DatabaseSync(path.join(this.root, 'media.db'));
    db.exec(`
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        original_name TEXT NOT NULL,
        relative_path TEXT NOT NULL UNIQUE,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        created TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_assets_sha ON assets(sha256);
      CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind);
    `);
    this.db = db;
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  private database(): SqliteDatabase {
    if (!this.db) throw new Error('media store 尚未初始化');
    return this.db;
  }

  async import(input: {
    kind: MediaKind;
    name: string;
    mime: string;
    title?: string;
    data: string;
  }): Promise<MediaAsset> {
    await this.init();

    const mime = input.mime.toLowerCase();
    const extension = extensions[mime];
    if (!extension) throw new Error(`不支持的媒体类型：${input.mime}`);
    if (!mime.startsWith(`${input.kind}/`)) {
      throw new Error(`媒体类型与分类不匹配：${input.kind} / ${input.mime}`);
    }

    const base64 = input.data.replace(/^data:[^;]+;base64,/, '');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length === 0) throw new Error('媒体内容为空');
    if (bytes.length > MAX_BYTES) throw new Error('媒体文件过大（上限 200MB）');

    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const db = this.database();
    const existing = db
      .prepare('SELECT * FROM assets WHERE sha256 = ? AND kind = ? LIMIT 1')
      .get(sha256, input.kind) as AssetRow | undefined;
    if (existing) return rowToAsset(existing);

    const id = randomUUID();
    const now = new Date();
    const folder = path.join(
      input.kind === 'image' ? 'images' : 'videos',
      String(now.getFullYear()),
      String(now.getMonth() + 1).padStart(2, '0'),
    );
    const relative = path.join(folder, `${id}-${safeFilename(input.name, extension)}`);
    const file = path.join(this.root, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);

    const title =
      input.title?.trim() ||
      path.basename(input.name, path.extname(input.name)).trim() ||
      '媒体';
    const created = now.toISOString();

    db.prepare(
      `INSERT INTO assets
        (id, kind, title, original_name, relative_path, mime, size, sha256, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.kind,
      title,
      input.name,
      relative,
      mime,
      bytes.length,
      sha256,
      created,
    );

    return {
      id,
      kind: input.kind,
      title,
      originalName: input.name,
      mime,
      size: bytes.length,
      sha256,
      created,
      url: assetUrl(relative),
    };
  }

  async list(kind?: MediaKind): Promise<MediaAsset[]> {
    await this.init();
    const db = this.database();
    const rows = (
      kind
        ? db
            .prepare('SELECT * FROM assets WHERE kind = ? ORDER BY created DESC')
            .all(kind)
        : db.prepare('SELECT * FROM assets ORDER BY created DESC').all()
    ) as unknown as AssetRow[];
    return rows.map(rowToAsset);
  }

  async delete(id: string): Promise<void> {
    await this.init();
    const db = this.database();
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(id) as AssetRow | undefined;
    if (!row) return;
    db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    await fs.rm(path.join(this.root, row.relative_path), { force: true });
  }
}

export async function mediaStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'media-store');
  const store = new MediaStore(dataDir);
  await store.init();

  config.register('media.import', (params) =>
    store.import(importSchema.parse(params) as Parameters<MediaStore['import']>[0]),
  );
  config.register('media.list', async (params) => ({
    assets: await store.list(listSchema.parse(params ?? {}).kind),
  }));
  config.register('media.delete', async (params) => {
    await store.delete(deleteSchema.parse(params).id);
    return { ok: true };
  });
}
