import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Context } from 'cordis';
import type { KernelPluginConfig } from '@workbench/kernel';
import {
  atomicWriteFile,
  openDatabase,
  resolveWithin,
  type SqliteDatabase,
} from '@workbench/storage';
import {
  deleteSchema,
  importAbortSchema,
  importBeginSchema,
  importChunkSchema,
  importFinishSchema,
  importSchema,
  listSchema,
  MAX_MEDIA_BYTES,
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
import { mediaMigrations } from './media-schema';
import { matchesMediaMagic } from './media-magic';
import {
  MediaUploadManager,
  type MediaUploadBeginInput,
  type MediaUploadFinishInput,
} from './media-upload';
import { batchMedia, batchSchema } from './media-batch';
import { manageTags, tagsSchema } from './media-tags';
import { collectUsage, collectUsageForAsset } from './media-usage';

const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const MANAGED_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export interface MediaUpdateInput {
  id: string;
  title?: string;
  tags?: string[];
  favorite?: boolean;
}

function runInTransaction<T>(db: SqliteDatabase, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 保留原始错误
    }
    throw error;
  }
}

export class MediaStore {
  private readonly root: string;
  private readonly notesDir: string;
  private readonly uploader: MediaUploadManager;
  private db: SqliteDatabase | null = null;

  constructor(dataDir: string, notesDir?: string) {
    this.root = path.join(dataDir, 'media');
    this.notesDir =
      notesDir ??
      path.join(path.dirname(dataDir), 'notes-store', 'notes');
    this.uploader = new MediaUploadManager(this.root, {
      validateType: (kind, mime) => {
        this.resolveType(kind, mime);
      },
      findExisting: (sha256, kind) => this.findExisting(sha256, kind),
      commit: (input) =>
        this.createAsset({
          kind: input.kind,
          name: input.name,
          mime: input.mime,
          extension: this.resolveType(input.kind, input.mime).extension,
          title: input.title,
          thumb: input.thumb,
          duration: input.duration,
          size: input.size,
          sha256: input.sha256,
          write: async (file) => {
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.rename(input.tempPath, file);
          },
        }),
    });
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
    await this.uploader.reset();

    this.db = openDatabase(
      path.join(this.root, 'media.db'),
      mediaMigrations,
    );
    // 上次异常退出可能留下孤儿文件或无主行；每天最多对账一次，避免每次启动全库扫描
    const marker = path.join(this.root, '.reconciled-at');
    const recentlyReconciled = await fs
      .stat(marker)
      .then((stat) => Date.now() - stat.mtimeMs < 24 * 60 * 60 * 1000)
      .catch(() => false);
    if (!recentlyReconciled) {
      await this.reconcile().catch((error) => {
        console.warn('[media-store] 磁盘对账失败:', error);
      });
      await fs.writeFile(marker, String(Date.now()), 'utf8').catch(() => {});
    }
  }

  close(): void {
    this.db?.close();
    this.db = null;
  }

  private database(): SqliteDatabase {
    if (!this.db) throw new Error('media store 尚未初始化');
    return this.db;
  }

  private resolveType(
    kind: MediaKind,
    mimeInput: string,
  ): { mime: string; extension: string } {
    const mime = mimeInput.toLowerCase();
    const extension = mediaExtensions[mime];
    if (!extension) throw new Error(`不支持的媒体类型：${mimeInput}`);
    if (!mime.startsWith(`${kind}/`)) {
      throw new Error(`媒体类型与分类不匹配：${kind} / ${mimeInput}`);
    }
    return { mime, extension };
  }

  private findExisting(sha256: string, kind: MediaKind): MediaAsset | undefined {
    const row = this.database()
      .prepare('SELECT * FROM assets WHERE sha256 = ? AND kind = ? LIMIT 1')
      .get(sha256, kind) as AssetRow | undefined;
    return row ? rowToAsset(row) : undefined;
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

    const { mime, extension } = this.resolveType(input.kind, input.mime);
    const base64 = input.data.replace(/^data:[^;]+;base64,/, '');
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.length === 0) throw new Error('媒体内容为空');
    if (bytes.length > MAX_MEDIA_BYTES) {
      throw new Error('媒体文件过大（上限 200MB）');
    }
    if (!matchesMediaMagic(mime, bytes)) {
      throw new Error('文件内容与声明类型不匹配');
    }

    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const existing = this.findExisting(sha256, input.kind);
    if (existing) return existing;

    return this.createAsset({
      kind: input.kind,
      name: input.name,
      mime,
      extension,
      title: input.title,
      thumb: input.thumb,
      duration: input.duration,
      size: bytes.length,
      sha256,
      write: async (file) => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, bytes);
      },
    });
  }

  /** 开始分片上传：先建临时文件，避免整段内容驻留内存。 */
  async importBegin(
    input: MediaUploadBeginInput,
  ): Promise<{ uploadId: string }> {
    await this.init();
    return this.uploader.begin(input);
  }

  importChunk(input: {
    uploadId: string;
    data: string;
  }): Promise<{ size: number }> {
    return this.uploader.chunk(input);
  }

  async importFinish(input: MediaUploadFinishInput): Promise<MediaAsset> {
    await this.init();
    return this.uploader.finish(input);
  }

  importAbort(input: { uploadId: string }): Promise<void> {
    return this.uploader.abort(input);
  }

  private async createAsset(input: {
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
  }): Promise<MediaAsset> {
    const db = this.database();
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
    const file = path.join(this.root, relative);
    await input.write(file);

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
          .rm(path.join(this.root, thumbPath), { force: true })
          .catch(() => {});
      }
      // 并发导入相同内容会撞 (sha256, kind) 唯一索引，复用已存在的那条
      try {
        const existing = this.findExisting(input.sha256, input.kind);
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
      await atomicWriteFile(path.join(this.root, relative), bytes);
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

  async update(input: MediaUpdateInput): Promise<MediaAsset> {
    await this.init();
    return this.updateRow(input);
  }

  /** 批量更新在同一事务内提交，避免中途失败留下部分更新。 */
  async updateMany(inputs: MediaUpdateInput[]): Promise<number> {
    if (inputs.length === 0) return 0;
    await this.init();
    runInTransaction(this.database(), () => {
      for (const input of inputs) this.updateRow(input);
    });
    return inputs.length;
  }

  private updateRow(input: MediaUpdateInput): MediaAsset {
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

  async usageMany(ids: string[]): Promise<Map<string, MediaUsageNote[]>> {
    await this.init();
    return collectUsage(this.database(), this.notesDir, ids);
  }

  async usage(id: string): Promise<MediaUsageNote[]> {
    await this.init();
    return collectUsageForAsset(this.database(), this.notesDir, id);
  }

  async delete(
    id: string,
    force = false,
    skipUsageCheck = false,
  ): Promise<void> {
    await this.init();
    const db = this.database();
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(id) as AssetRow | undefined;
    if (!row) return;

    if (!skipUsageCheck) {
      const used = await this.usage(id);
      if (used.length > 0 && !force) {
        throw new Error(`媒体正被 ${used.length} 篇笔记引用，不能直接删除`);
      }
    }

    this.deleteRows([id]);
    await this.removeAssetFile(row);
  }

  /**
   * 批量删除：数据库行在一个事务里删除，文件随后并行清理。
   * 调用方负责先完成引用检查。
   */
  async deleteMany(ids: string[]): Promise<number> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return 0;
    await this.init();
    const db = this.database();
    const rows: AssetRow[] = [];
    for (const id of unique) {
      const row = db
        .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
        .get(id) as AssetRow | undefined;
      if (row) rows.push(row);
    }
    if (rows.length === 0) return 0;

    this.deleteRows(rows.map((row) => row.id));
    await Promise.all(rows.map((row) => this.removeAssetFile(row)));
    return rows.length;
  }

  private deleteRows(ids: string[]): void {
    const db = this.database();
    runInTransaction(db, () => {
      const remove = db.prepare('DELETE FROM assets WHERE id = ?');
      for (const id of ids) remove.run(id);
    });
  }

  private async removeAssetFile(row: AssetRow): Promise<void> {
    // 逐个删除文件并各自兜底，单个文件占用不应阻断另一个的清理
    for (const relative of [row.relative_path, row.thumb_path]) {
      if (!relative) continue;
      const file = resolveWithin(this.root, relative);
      if (!file) {
        console.warn(`[media-store] 跳过非法文件路径 ${relative}`);
        continue;
      }
      await fs.rm(file, { force: true }).catch((error) => {
        console.warn(`[media-store] 删除文件失败 ${relative}:`, error);
      });
    }
  }

  /**
   * 磁盘与数据库对账：删除文件已丢失的行、清掉不再被引用的托管文件。
   * 只处理本应用生成的 UUID 命名文件，避免误删用户手工放入的内容。
   */
  async reconcile(): Promise<{ removedRows: number; removedFiles: number }> {
    await this.init();
    const db = this.database();
    const rows = db
      .prepare('SELECT * FROM assets')
      .all() as unknown as AssetRow[];
    const alive: AssetRow[] = [];
    const missing: AssetRow[] = [];

    for (const row of rows) {
      const file = resolveWithin(this.root, row.relative_path);
      if (!file) {
        missing.push(row);
        continue;
      }
      try {
        const stat = await fs.stat(file);
        if (stat.isFile()) alive.push(row);
        else missing.push(row);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          missing.push(row);
        } else {
          alive.push(row);
        }
      }
    }

    if (missing.length > 0) {
      this.deleteRows(missing.map((row) => row.id));
    }

    const known = new Set<string>();
    for (const row of alive) {
      known.add(row.relative_path);
      if (row.thumb_path) known.add(row.thumb_path);
    }
    let removedFiles = 0;
    for (const folder of ['images', 'videos', 'thumbs']) {
      removedFiles += await this.pruneFolder(
        path.join(this.root, folder),
        known,
      );
    }
    return { removedRows: missing.length, removedFiles };
  }

  private async pruneFolder(
    folder: string,
    known: Set<string>,
  ): Promise<number> {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.warn(`[media-store] 读取目录失败 ${folder}:`, error);
      }
      return 0;
    }

    let removed = 0;
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        removed += await this.pruneFolder(full, known);
        continue;
      }
      if (!entry.isFile()) continue;
      const relative = path.relative(this.root, full);
      if (known.has(relative)) continue;
      if (!MANAGED_FILE_PATTERN.test(entry.name)) continue;
      await fs.rm(full, { force: true }).catch(() => {});
      removed += 1;
    }
    return removed;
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
  config.register('media.importBegin', (params) =>
    store.importBegin(
      importBeginSchema.parse(params) as Parameters<
        MediaStore['importBegin']
      >[0],
    ),
  );
  config.register('media.importChunk', (params) =>
    store.importChunk(
      importChunkSchema.parse(params) as Parameters<
        MediaStore['importChunk']
      >[0],
    ),
  );
  config.register('media.importFinish', (params) =>
    store.importFinish(
      importFinishSchema.parse(params) as Parameters<
        MediaStore['importFinish']
      >[0],
    ),
  );
  config.register('media.importAbort', (params) =>
    store.importAbort(
      importAbortSchema.parse(params) as Parameters<
        MediaStore['importAbort']
      >[0],
    ),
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
  config.register('media.batch', (params) =>
    batchMedia(store, batchSchema.parse(params)),
  );
  config.register('media.tags', (params) =>
    manageTags(store, tagsSchema.parse(params)),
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
