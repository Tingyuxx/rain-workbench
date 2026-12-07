import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  assetUrl,
  deleteSchema,
  importSchema,
  listSchema,
  mediaExtensions,
  normalizeTags,
  parseTags,
  rowToAsset,
  safeFilename,
  searchSchema,
  updateSchema,
  type AssetRow,
  type MediaAsset,
  type MediaKind,
  type MediaUsageNote,
} from './media-format';

// 通过运行时内置模块加载，避免打包器把 node:sqlite 改写成第三方 sqlite
const sqlite = process.getBuiltinModule(
  'node:sqlite',
) as typeof import('node:sqlite');
type SqliteDatabase = InstanceType<typeof sqlite.DatabaseSync>;

const MAX_BYTES = 200 * 1024 * 1024;
const MAX_THUMB_BYTES = 5 * 1024 * 1024;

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
    await fs.mkdir(path.join(this.root, 'thumbs', 'images'), {
      recursive: true,
    });
    await fs.mkdir(path.join(this.root, 'thumbs', 'videos'), {
      recursive: true,
    });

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
        favorite INTEGER NOT NULL DEFAULT 0,
        thumb_path TEXT,
        duration REAL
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
    if (!columns.some((column) => column.name === 'thumb_path')) {
      db.exec('ALTER TABLE assets ADD COLUMN thumb_path TEXT');
    }
    if (!columns.some((column) => column.name === 'duration')) {
      db.exec('ALTER TABLE assets ADD COLUMN duration REAL');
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
    thumb?: string;
    duration?: number;
  }): Promise<MediaAsset> {
    await this.init();

    const mime = input.mime.toLowerCase();
    const extension = mediaExtensions[mime];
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

    const thumbPath = await this.writeThumb(input.kind, id, input.thumb);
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
      mime,
      bytes.length,
      sha256,
      created,
      '[]',
      0,
      thumbPath,
      duration,
    );

    return rowToAsset({
      id,
      kind: input.kind,
      title,
      original_name: input.name,
      relative_path: relative,
      mime,
      size: bytes.length,
      sha256,
      created,
      tags: '[]',
      favorite: 0,
      thumb_path: thumbPath,
      duration,
    });
  }

  private async writeThumb(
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
      const file = path.join(this.root, relative);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes);
      return relative;
    } catch (error) {
      console.warn('[media-store] 缩略图写入失败:', error);
      return null;
    }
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
    // 逐个删除文件并各自兜底，单个文件占用不应阻断另一个的清理
    for (const relative of [row.relative_path, row.thumb_path]) {
      if (!relative) continue;
      await fs.rm(path.join(this.root, relative), { force: true }).catch(
        (error) => {
          console.warn(`[media-store] 删除文件失败 ${relative}:`, error);
        },
      );
    }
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
