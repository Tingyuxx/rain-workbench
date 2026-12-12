import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface BackedUpFile {
  /** 相对 profile 根的 POSIX 路径 */
  path: string;
  size: number;
  mtimeMs: number;
  sha256: string;
}

export interface SourceFile {
  /** 相对 profile 根的 POSIX 路径 */
  relative: string;
  absolute: string;
  size: number;
  mtimeMs: number;
}

export interface PreviousFiles {
  /** 上一份备份的 profile 根目录 */
  root: string;
  /** 上一份 manifest 的文件条目，按相对路径索引 */
  files: Map<string, BackedUpFile>;
}

export class BackupCancelledError extends Error {
  constructor() {
    super('备份已取消');
    this.name = 'BackupCancelledError';
  }
}

export interface CopyHooks {
  isCancelled?: () => boolean;
  onFileDone?: (file: SourceFile) => void;
}

/** 流式计算文件 SHA-256，避免整文件读入内存。 */
export async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/**
 * 递归列出 sourceRoot 下应备份的文件，跳过 isExcluded 命中的路径。
 * 不跟随符号链接 / junction，避免备份逃逸与循环。
 */
export async function walkFiles(
  sourceRoot: string,
  isExcluded: (rel: string) => boolean,
): Promise<SourceFile[]> {
  const files: SourceFile[] = [];

  async function visit(dir: string, relDir: string): Promise<void> {
    const items = await fsp.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const rel = relDir ? `${relDir}/${item.name}` : item.name;
      const abs = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        if (isExcluded(rel)) continue;
        await visit(abs, rel);
        continue;
      }
      if (!item.isFile()) continue;
      if (isExcluded(rel)) continue;
      const stat = await fsp.stat(abs).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!stat) continue;
      files.push({
        relative: rel,
        absolute: abs,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    }
  }

  await visit(sourceRoot, '');
  files.sort((a, b) => a.relative.localeCompare(b.relative));
  return files;
}

/**
 * 判断是否可复用上一份：同相对路径、size 与 mtime 均一致。
 * 命中返回上一份文件路径与既有 sha256（内容未变），否则 null。
 */
export function shouldLink(
  source: SourceFile,
  prev: PreviousFiles | null,
): { prevFile: string; sha256: string } | null {
  if (!prev) return null;
  const entry = prev.files.get(source.relative);
  if (!entry) return null;
  if (entry.size !== source.size || entry.mtimeMs !== source.mtimeMs) {
    return null;
  }
  return {
    prevFile: path.join(prev.root, ...source.relative.split('/')),
    sha256: entry.sha256,
  };
}

// 硬链接不可用/源已不在时的回退错误；其它错误应上抛触发清理
const LINK_FALLBACK_CODES = new Set([
  'EXDEV',
  'EPERM',
  'ENOTSUP',
  'EACCES',
  'EINVAL',
  'ENOENT',
]);

export function isLinkFallback(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && LINK_FALLBACK_CODES.has(code);
}

/**
 * 把扫描到的源文件复制到 destRoot。传入 prev 时，未变文件优先硬链接
 * 复用上一份（省空间且复用 sha256），失败自动回退复制。
 */
export interface CopyResult {
  files: BackedUpFile[];
  copiedBytes: number;
  copiedFiles: number;
  linkedBytes: number;
  linkedFiles: number;
}

// 并发复制文件数；受磁盘 IO 限制，过大收益有限
const COPY_CONCURRENCY = 4;

export async function copyFiles(
  files: SourceFile[],
  destRoot: string,
  prev: PreviousFiles | null = null,
  hooks: CopyHooks = {},
): Promise<CopyResult> {
  const out: BackedUpFile[] = new Array(files.length);
  let copiedBytes = 0;
  let copiedFiles = 0;
  let linkedBytes = 0;
  let linkedFiles = 0;
  let failure: unknown = null;
  let cursor = 0;

  async function worker(): Promise<void> {
    for (;;) {
      if (failure) return;
      const index = cursor;
      cursor += 1;
      if (index >= files.length) return;
      if (hooks.isCancelled?.()) {
        failure = new BackupCancelledError();
        return;
      }
      const file = files[index];
      try {
        const dest = path.join(destRoot, ...file.relative.split('/'));
        await fsp.mkdir(path.dirname(dest), { recursive: true });

        const link = shouldLink(file, prev);
        if (link) {
          try {
            await fsp.link(link.prevFile, dest);
            out[index] = {
              path: file.relative,
              size: file.size,
              mtimeMs: file.mtimeMs,
              sha256: link.sha256,
            };
            linkedBytes += file.size;
            linkedFiles += 1;
            hooks.onFileDone?.(file);
            continue;
          } catch (error) {
            if (!isLinkFallback(error)) throw error;
          }
        }

        await fsp.copyFile(file.absolute, dest);
        // 以复制后的实际大小入清单，避免源文件在备份窗口内被追加导致校验不符
        const destStat = await fsp.stat(dest);
        out[index] = {
          path: file.relative,
          size: destStat.size,
          mtimeMs: file.mtimeMs,
          sha256: await sha256File(dest),
        };
        copiedBytes += destStat.size;
        copiedFiles += 1;
        hooks.onFileDone?.(file);
      } catch (error) {
        failure = failure ?? error;
        return;
      }
    }
  }

  const workers = Array.from(
    { length: Math.min(COPY_CONCURRENCY, files.length) },
    () => worker(),
  );
  await Promise.all(workers);
  if (failure) throw failure;

  return { files: out, copiedBytes, copiedFiles, linkedBytes, linkedFiles };
}
