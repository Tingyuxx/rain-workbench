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
  tags: string[];
  favorite: boolean;
  url: string;
}

export interface MediaUsageNote {
  id: string;
  title: string;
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

const searchSchema = z.object({
  kind: z.enum(['image', 'video']).optional(),
  query: z.string().max(200).optional(),
  tag: z.string().max(40).optional(),
  favorite: z.boolean().optional(),
});

const updateSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(200).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
  favorite: z.boolean().optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1).max(64),
  force: z.boolean().optional(),
});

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
  tags: string;
  favorite: number;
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

function normalizeTags(tags: string[]): string[] {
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

function parseTags(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((tag): tag is string => typeof tag === 'string');
  } catch {
    return [];
  }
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
    tags: parseTags(row.tags),
    favorite: row.favorite === 1,
    url: assetUrl(row.relative_path),
  };
}

export class MediaStore {
  private readonly root: string;
  private readonly notesDir: string;
  private db: SqliteDatabase | null = null;

  constructor(dataDir: string, notesDir?: string) {
    this.root = path.join(dataDir, 'media');
    this.notesDir =
      notesDir ??
      path.join(path.dirname(dataDir), 'notes-store', 'notes');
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
        created TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_assets_sha ON assets(sha256);
      CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind);
    `);

    const columns = db
      .prepare('PRAGMA table_info(assets)')
      .all() as unknown as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'tags')) {
      db.exec("ALTER TABLE assets ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'");
    }
    if (!columns.some((column) => column.name === 'favorite')) {
      db.exec(
        'ALTER TABLE assets ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0',
      );
    }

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
        (id, kind, title, original_name, relative_path, mime, size, sha256, created, tags, favorite)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      '[]',
      0,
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
      tags: [],
      favorite: false,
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

  async search(input: {
    kind?: MediaKind;
    query?: string;
    tag?: string;
    favorite?: boolean;
  }): Promise<MediaAsset[]> {
    const assets = await this.list(input.kind);
    const needle = input.query?.trim().toLowerCase() ?? '';
    const tag = input.tag?.trim().toLowerCase() ?? '';

    return assets.filter((asset) => {
      if (input.favorite && !asset.favorite) return false;
      if (tag && !asset.tags.some((item) => item.toLowerCase() === tag)) {
        return false;
      }
      if (!needle) return true;
      return (
        asset.title.toLowerCase().includes(needle) ||
        asset.originalName.toLowerCase().includes(needle) ||
        asset.tags.some((item) => item.toLowerCase().includes(needle))
      );
    });
  }

  async update(input: {
    id: string;
    title?: string;
    tags?: string[];
    favorite?: boolean;
  }): Promise<MediaAsset> {
    await this.init();
    const db = this.database();
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(input.id) as AssetRow | undefined;
    if (!row) throw new Error('媒体不存在');

    const title =
      input.title !== undefined ? input.title.trim() || row.title : row.title;
    const tags =
      input.tags !== undefined
        ? normalizeTags(input.tags)
        : parseTags(row.tags);
    const favorite =
      input.favorite !== undefined
        ? input.favorite
          ? 1
          : 0
        : row.favorite;

    db.prepare(
      'UPDATE assets SET title = ?, tags = ?, favorite = ? WHERE id = ?',
    ).run(title, JSON.stringify(tags), favorite, input.id);

    return rowToAsset({
      ...row,
      title,
      tags: JSON.stringify(tags),
      favorite,
    });
  }

  async usage(id: string): Promise<MediaUsageNote[]> {
    await this.init();
    const db = this.database();
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(id) as AssetRow | undefined;
    if (!row) return [];

    const url = assetUrl(row.relative_path);
    const urls = [url];
    try {
      urls.push(decodeURIComponent(url));
    } catch {
      // 非法编码时忽略解码变体
    }

    const entries = await fs
      .readdir(this.notesDir, { withFileTypes: true })
      .catch(() => []);
    const notes: MediaUsageNote[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      let content: string;
      try {
        content = await fs.readFile(path.join(this.notesDir, entry.name), 'utf8');
      } catch {
        continue;
      }
      if (!urls.some((candidate) => content.includes(candidate))) continue;
      const titleMatch = content.match(/^title:\s*(.+?)\s*$/m);
      const title = titleMatch
        ? titleMatch[1].replace(/^['"]|['"]$/g, '').trim()
        : '未命名笔记';
      notes.push({ id: entry.name.slice(0, -3), title });
    }
    return notes;
  }

  async delete(id: string, force = false): Promise<void> {
    await this.init();
    const db = this.database();
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(id) as AssetRow | undefined;
    if (!row) return;

    const used = await this.usage(id);
    if (used.length > 0 && !force) {
      throw new Error(`媒体正被 ${used.length} 篇笔记引用，不能直接删除`);
    }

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
  config.register('media.search', async (params) => ({
    assets: await store.search(searchSchema.parse(params ?? {})),
  }));
  config.register('media.update', (params) =>
    store.update(updateSchema.parse(params)),
  );
  config.register('media.usage', async (params) => ({
    notes: await store.usage(deleteSchema.parse(params).id),
  }));
  config.register('media.delete', async (params) => {
    const input = deleteSchema.parse(params);
    await store.delete(input.id, input.force ?? false);
    return { ok: true };
  });
}
