import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { openDatabase, type SqliteDatabase } from '@workbench/storage';
import {
  MAX_MEDIA_BYTES,
  mediaExtensions,
  normalizeTags,
  parseTags,
  rowToAsset,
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
import { collectUsage, collectUsageForAsset } from './media-usage';
import {
  createAsset,
  findExisting,
  type AssetContext,
  type CreateAssetInput,
} from './media-asset';
import {
  deleteAsset,
  deleteAssets,
  reconcileAssets,
  runInTransaction,
  type MaintenanceContext,
} from './media-maintenance';

export interface MediaUpdateInput {
  id: string;
  title?: string;
  tags?: string[];
  favorite?: boolean;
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
      findExisting: (sha256, kind) =>
        findExisting(this.database(), sha256, kind),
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

  private assetContext(): AssetContext {
    return { db: this.database(), root: this.root };
  }

  private maintenanceContext(): MaintenanceContext {
    return { db: this.database(), root: this.root };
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
    const existing = findExisting(this.database(), sha256, input.kind);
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

  private createAsset(input: CreateAssetInput): Promise<MediaAsset> {
    return createAsset(this.assetContext(), input);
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
    return deleteAsset(
      this.maintenanceContext(),
      (mediaId) => this.usage(mediaId),
      id,
      force,
      skipUsageCheck,
    );
  }

  async deleteMany(ids: string[]): Promise<number> {
    // 空数组不触发 init，保持与拆分前的副作用一致
    if (ids.length === 0) return 0;
    await this.init();
    return deleteAssets(this.maintenanceContext(), ids);
  }

  async reconcile(): Promise<{ removedRows: number; removedFiles: number }> {
    await this.init();
    return reconcileAssets(this.maintenanceContext());
  }
}
