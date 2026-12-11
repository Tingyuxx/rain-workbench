import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_MEDIA_BYTES, type MediaAsset, type MediaKind } from './media-format';
import { matchesMediaMagic } from './media-magic';

const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
const MAX_UPLOADS = 4;
// 按最后活动时间判断，慢速大文件只要还在传就不会被清理
const UPLOAD_TTL_MS = 10 * 60 * 1000;
const UPLOAD_DIR = '.uploads';

export interface MediaUploadBeginInput {
  kind: MediaKind;
  name: string;
  mime: string;
  title?: string;
}

export interface MediaUploadFinishInput {
  uploadId: string;
  thumb?: string;
  duration?: number;
}

export interface MediaUploadCommitInput extends MediaUploadBeginInput {
  size: number;
  sha256: string;
  tempPath: string;
  thumb?: string;
  duration?: number;
}

export interface MediaUploadHooks {
  /** 校验 MIME 与分类是否匹配，不匹配时抛错 */
  validateType: (kind: MediaKind, mime: string) => void;
  findExisting: (sha256: string, kind: MediaKind) => MediaAsset | undefined;
  commit: (input: MediaUploadCommitInput) => Promise<MediaAsset>;
}

interface UploadState {
  uploadId: string;
  kind: MediaKind;
  name: string;
  mime: string;
  title?: string;
  tempPath: string;
  size: number;
  updated: number;
  chain: Promise<void>;
}

/**
 * 分片导入的临时文件状态机：只负责接收分片与清理，
 * 校验、查重与入库由 MediaStore 通过 hooks 提供。
 */
export class MediaUploadManager {
  private readonly dir: string;
  private readonly uploads = new Map<string, UploadState>();

  constructor(
    mediaRoot: string,
    private readonly hooks: MediaUploadHooks,
  ) {
    this.dir = path.join(mediaRoot, UPLOAD_DIR);
  }

  /** 上次异常退出留下的分片没有对应会话，直接清空 */
  async reset(): Promise<void> {
    await fs.rm(this.dir, { recursive: true, force: true }).catch(() => {});
  }

  async begin(input: MediaUploadBeginInput): Promise<{ uploadId: string }> {
    this.hooks.validateType(input.kind, input.mime);
    this.sweep();
    if (this.uploads.size >= MAX_UPLOADS) {
      throw new Error('同时进行的导入过多，请稍后再试');
    }

    const uploadId = randomUUID();
    await fs.mkdir(this.dir, { recursive: true });
    const tempPath = path.join(this.dir, `${uploadId}.part`);
    await fs.writeFile(tempPath, Buffer.alloc(0));
    this.uploads.set(uploadId, {
      uploadId,
      kind: input.kind,
      name: input.name,
      mime: input.mime.toLowerCase(),
      title: input.title,
      tempPath,
      size: 0,
      updated: Date.now(),
      chain: Promise.resolve(),
    });
    return { uploadId };
  }

  async chunk(input: { uploadId: string; data: string }): Promise<{ size: number }> {
    const state = this.requireUpload(input.uploadId);
    const bytes = Buffer.from(
      input.data.replace(/^data:[^;]+;base64,/, ''),
      'base64',
    );
    if (bytes.length === 0 || bytes.length > MAX_CHUNK_BYTES) {
      // 异常客户端直接终止会话，避免留下无人认领的分片
      await this.abort({ uploadId: state.uploadId });
      throw new Error(bytes.length === 0 ? '分片内容为空' : '导入分片过大');
    }

    const projected = state.size + bytes.length;
    if (projected > MAX_MEDIA_BYTES) {
      await this.abort({ uploadId: state.uploadId });
      throw new Error('媒体文件过大（上限 200MB）');
    }
    state.size = projected;
    state.updated = Date.now();
    state.chain = state.chain.then(() => fs.appendFile(state.tempPath, bytes));
    await state.chain;
    return { size: projected };
  }

  async finish(input: MediaUploadFinishInput): Promise<MediaAsset> {
    const state = this.requireUpload(input.uploadId);
    // 先移出会话表，收尾期间不再接受新分片
    this.uploads.delete(state.uploadId);
    try {
      await state.chain;
      const stat = await fs.stat(state.tempPath).catch(() => null);
      const size = stat?.size ?? 0;
      if (size === 0) throw new Error('媒体内容为空');
      if (size !== state.size) throw new Error('导入分片不完整，请重试');

      const header = await this.readHeader(state.tempPath);
      if (!matchesMediaMagic(state.mime, header)) {
        throw new Error('文件内容与声明类型不匹配');
      }
      const sha256 = await this.hashFile(state.tempPath);
      const existing = this.hooks.findExisting(sha256, state.kind);
      if (existing) return existing;

      return await this.hooks.commit({
        kind: state.kind,
        name: state.name,
        mime: state.mime,
        title: state.title,
        tempPath: state.tempPath,
        thumb: input.thumb,
        duration: input.duration,
        size,
        sha256,
      });
    } finally {
      await fs.rm(state.tempPath, { force: true }).catch(() => {});
    }
  }

  /** 取消导入：清理临时文件，可重复调用。 */
  async abort(input: { uploadId: string }): Promise<void> {
    const state = this.uploads.get(input.uploadId);
    if (!state) return;
    this.uploads.delete(input.uploadId);
    await state.chain.catch(() => {});
    await fs.rm(state.tempPath, { force: true }).catch(() => {});
  }

  private requireUpload(uploadId: string): UploadState {
    const state = this.uploads.get(uploadId);
    if (!state) throw new Error('导入会话不存在或已结束，请重新导入');
    return state;
  }

  private sweep(): void {
    const cutoff = Date.now() - UPLOAD_TTL_MS;
    for (const [id, state] of this.uploads) {
      if (state.updated >= cutoff) continue;
      this.uploads.delete(id);
      void state.chain
        .catch(() => {})
        .then(() => fs.rm(state.tempPath, { force: true }).catch(() => {}));
    }
  }

  private async readHeader(file: string): Promise<Buffer> {
    const handle = await fs.open(file, 'r');
    try {
      const buffer = Buffer.alloc(64);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  private hashFile(file: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = createReadStream(file);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }
}
