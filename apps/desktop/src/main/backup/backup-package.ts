import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import yauzl from 'yauzl';
import yazl from 'yazl';
import type { BackupPackageProgress } from '@workbench/shared/backup/backup';

export class BackupPackageCancelledError extends Error {
  constructor() {
    super('操作已取消');
    this.name = 'BackupPackageCancelledError';
  }
}

export interface BackupPackageHooks {
  onProgress?: (progress: BackupPackageProgress) => void;
  isCancelled?: () => boolean;
}

/** 导入上限：阻止异常/恶意包无限占用磁盘。 */
const MAX_PACKAGE_ENTRIES = 200_000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 ** 3;

interface PackageFile {
  absolute: string;
  relative: string;
  size: number;
}

/** 已经压缩过的媒体/归档不再 deflate，节省 CPU 与时间。 */
const STORED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.avif',
  '.mp4',
  '.webm',
  '.mov',
  '.mkv',
  '.mp3',
  '.m4a',
  '.zip',
  '.gz',
  '.7z',
]);

function shouldCompress(relative: string): boolean {
  return !STORED_EXTENSIONS.has(path.extname(relative).toLowerCase());
}

/** 递归列出目录下的文件（不跟随符号链接）。 */
async function listFiles(root: string): Promise<PackageFile[]> {
  const files: PackageFile[] = [];

  async function visit(dir: string, relDir: string): Promise<void> {
    const items = await fsp.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const rel = relDir ? `${relDir}/${item.name}` : item.name;
      const abs = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        await visit(abs, rel);
        continue;
      }
      if (!item.isFile()) continue;
      const stat = await fsp.stat(abs);
      files.push({ absolute: abs, relative: rel, size: stat.size });
    }
  }

  await visit(root, '');
  files.sort((a, b) => a.relative.localeCompare(b.relative));
  return files;
}

/** 规范化 zip 条目路径；拒绝绝对路径、盘符、空段与 `..`。 */
export function safeEntryPath(name: string): {
  relative: string;
  isDirectory: boolean;
} {
  const posix = name.replace(/\\/g, '/');
  if (!posix || posix.includes('\0')) {
    throw new Error('备份包含无效路径');
  }
  if (posix.startsWith('/') || /^[a-zA-Z]:/.test(posix)) {
    throw new Error(`备份包含非法绝对路径：${name}`);
  }
  const isDirectory = posix.endsWith('/');
  const trimmed = isDirectory ? posix.slice(0, -1) : posix;
  const segments = trimmed.split('/');
  if (
    segments.length === 0 ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`备份包含非法路径：${name}`);
  }
  return { relative: segments.join('/'), isDirectory };
}

function stampFrom(createdAt: string): string {
  const date = new Date(createdAt);
  const value = Number.isFinite(date.getTime()) ? date : new Date();
  const pad = (input: number): string => String(input).padStart(2, '0');
  return (
    `${value.getFullYear()}${pad(value.getMonth() + 1)}${pad(value.getDate())}` +
    `-${pad(value.getHours())}${pad(value.getMinutes())}${pad(value.getSeconds())}`
  );
}

async function uniqueDir(targetDir: string, base: string): Promise<string> {
  let candidate = path.join(targetDir, base);
  let suffix = 1;
  for (;;) {
    try {
      await fsp.access(candidate);
      suffix += 1;
      candidate = path.join(targetDir, `${base}-${suffix}`);
    } catch {
      return candidate;
    }
  }
}

/** 把一份备份目录流式打包成 zip；失败或取消时清理临时文件。 */
export async function exportBackupPackage(
  backupDir: string,
  destZip: string,
  hooks: BackupPackageHooks = {},
): Promise<{ files: number; bytes: number }> {
  if (hooks.isCancelled?.()) throw new BackupPackageCancelledError();
  const files = await listFiles(backupDir);
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  await fsp.mkdir(path.dirname(destZip), { recursive: true });

  const tmp = `${destZip}.tmp`;
  const zip = new yazl.ZipFile();
  const output = fs.createWriteStream(tmp);
  const finished = new Promise<void>((resolve, reject) => {
    output.on('close', () => resolve());
    output.on('error', reject);
    zip.outputStream.on('error', reject);
  });
  zip.outputStream.pipe(output);

  try {
    let bytesDone = 0;
    for (let index = 0; index < files.length; index += 1) {
      if (hooks.isCancelled?.()) throw new BackupPackageCancelledError();
      const file = files[index];
      zip.addFile(file.absolute, file.relative, {
        compress: shouldCompress(file.relative),
      });
      bytesDone += file.size;
      hooks.onProgress?.({
        kind: 'export',
        phase: 'zip',
        filesDone: index + 1,
        filesTotal: files.length,
        bytesDone,
        bytesTotal: totalBytes,
      });
    }
    zip.end();
    await finished;
    await fsp.rm(destZip, { force: true }).catch(() => {});
    await fsp.rename(tmp, destZip);
    return { files: files.length, bytes: totalBytes };
  } catch (error) {
    // Windows 上写入流未关闭时删除会因句柄占用失败，先等 close 再移除。
    if (!output.closed) {
      await new Promise<void>((resolve) => {
        output.once('close', () => resolve());
        output.destroy();
      });
    }
    await fsp.rm(tmp, { force: true }).catch(() => {});
    await finished.catch(() => {});
    throw error;
  }
}

interface ExtractResult {
  files: number;
  bytes: number;
}

/** 解压 zip 到临时目录，逐条目校验路径安全。 */
function extractZip(
  zipPath: string,
  targetDir: string,
  hooks: BackupPackageHooks,
): Promise<ExtractResult> {
  return new Promise<ExtractResult>((resolve, reject) => {
    yauzl.open(
      zipPath,
      { lazyEntries: true, autoClose: true },
      (openError, zipfile) => {
        if (openError || !zipfile) {
          reject(openError ?? new Error('无法读取备份包'));
          return;
        }

        let filesDone = 0;
        let bytesDone = 0;
        const total = zipfile.entryCount;
        let settled = false;
        const activeOutputs = new Set<fs.WriteStream>();

        const closeOutput = (output: fs.WriteStream): Promise<void> =>
          new Promise<void>((resolve) => {
            if (output.closed) {
              resolve();
              return;
            }
            output.once('close', () => resolve());
            output.destroy();
          });

        const fail = (error: unknown): void => {
          if (settled) return;
          settled = true;
          try {
            zipfile.close();
          } catch {
            // ignore
          }
          // 等所有在途写流关闭后再让调用方删临时目录，避免 Windows 句柄占用。
          void Promise.all([...activeOutputs].map(closeOutput)).then(() =>
            reject(error instanceof Error ? error : new Error(String(error))),
          );
        };

        if (total > MAX_PACKAGE_ENTRIES) {
          fail(new Error('备份包条目过多，已拒绝导入'));
          return;
        }
        zipfile.on('error', fail);
        zipfile.on('entry', (entry) => {
          if (settled) return;
          if (hooks.isCancelled?.()) {
            fail(new BackupPackageCancelledError());
            return;
          }
          void (async () => {
            const { relative, isDirectory } = safeEntryPath(entry.fileName);
            const target = path.join(targetDir, ...relative.split('/'));
            if (isDirectory) {
              await fsp.mkdir(target, { recursive: true });
              zipfile.readEntry();
              return;
            }
            const entryBytes =
              typeof entry.uncompressedSize === 'number'
                ? entry.uncompressedSize
                : 0;
            if (bytesDone + entryBytes > MAX_UNCOMPRESSED_BYTES) {
              throw new Error('备份包解压后过大，已拒绝导入');
            }
            await fsp.mkdir(path.dirname(target), { recursive: true });
            await new Promise<void>((done, error) => {
              zipfile.openReadStream(entry, (streamError, stream) => {
                if (streamError || !stream) {
                  error(streamError ?? new Error('无法读取备份条目'));
                  return;
                }
                const output = fs.createWriteStream(target);
                activeOutputs.add(output);
                output.once('close', () => activeOutputs.delete(output));
                stream.on('error', error);
                output.on('error', error);
                output.on('close', () => done());
                stream.pipe(output);
              });
            });
            filesDone += 1;
            bytesDone += entryBytes;
            hooks.onProgress?.({
              kind: 'import',
              phase: 'extract',
              filesDone,
              filesTotal: total,
              bytesDone,
              bytesTotal: 0,
            });
            zipfile.readEntry();
          })().catch(fail);
        });
        zipfile.on('end', () => {
          if (settled) return;
          settled = true;
          resolve({ files: filesDone, bytes: bytesDone });
        });
        zipfile.readEntry();
      },
    );
  });
}

/** 校验解压结果与 manifest 一致（存在性与大小）。 */
async function validateManifest(root: string): Promise<void> {
  const raw = await fsp
    .readFile(path.join(root, 'manifest.json'), 'utf8')
    .catch(() => null);
  if (!raw) throw new Error('备份包缺少 manifest.json');
  let manifest: unknown;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new Error('备份清单无法解析');
  }
  const record = manifest as {
    format?: unknown;
    files?: unknown;
    databases?: unknown;
  };
  if (record.format !== 1) {
    throw new Error('备份包格式与当前应用不兼容');
  }
  if (!Array.isArray(record.files) || !Array.isArray(record.databases)) {
    throw new Error('备份清单缺少文件列表');
  }
  const seen = new Set<string>();
  const check = async (
    entries: unknown[],
    base: 'profile' | 'db',
  ): Promise<void> => {
    for (const item of entries as Array<{
      path?: unknown;
      size?: unknown;
      sha256?: unknown;
    }>) {
      const relative = typeof item.path === 'string' ? item.path : '';
      if (!relative) throw new Error('备份清单包含无效路径');
      const { relative: safe, isDirectory } = safeEntryPath(relative);
      if (isDirectory) throw new Error('备份清单路径必须是文件');
      if (seen.has(safe)) throw new Error(`备份清单含重复路径：${safe}`);
      seen.add(safe);
      if (
        typeof item.size !== 'number' ||
        !Number.isFinite(item.size) ||
        typeof item.sha256 !== 'string' ||
        !item.sha256
      ) {
        throw new Error(`备份清单缺少大小或校验值：${safe}`);
      }
      const absolute = path.join(root, base, ...safe.split('/'));
      const stat = await fsp.stat(absolute).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw new Error(`备份包缺少文件：${safe}`);
      }
      if (stat.size !== item.size) {
        throw new Error(`备份包文件大小不符：${safe}`);
      }
    }
  };

  await check(record.files, 'profile');
  await check(record.databases, 'db');
}

/**
 * 导入 zip 备份包：解压到临时目录 → 校验 → 改名为 workbench-* 进入备份历史。
 * 失败或取消时清理临时目录。
 */
export async function importBackupPackage(
  zipPath: string,
  targetDir: string,
  hooks: BackupPackageHooks = {},
): Promise<{ dir: string }> {
  await fsp.mkdir(targetDir, { recursive: true });
  // 使用与宿主 stale 清理一致的 `.workbench-tmp-` 前缀，崩溃残留可被回收。
  const tmp = path.join(
    targetDir,
    `.workbench-tmp-import-${crypto.randomUUID().slice(0, 8)}`,
  );
  await fsp.mkdir(tmp, { recursive: true });

  try {
    await extractZip(zipPath, tmp, hooks);
    if (hooks.isCancelled?.()) throw new BackupPackageCancelledError();
    hooks.onProgress?.({
      kind: 'import',
      phase: 'verify',
      filesDone: 0,
      filesTotal: 0,
      bytesDone: 0,
      bytesTotal: 0,
    });
    await validateManifest(tmp);

    const manifest = JSON.parse(
      await fsp.readFile(path.join(tmp, 'manifest.json'), 'utf8'),
    ) as { createdAt?: unknown };
    const createdAt =
      typeof manifest.createdAt === 'string' ? manifest.createdAt : '';
    const finalDir = await uniqueDir(
      targetDir,
      `workbench-${stampFrom(createdAt)}`,
    );
    await fsp.rename(tmp, finalDir);
    return { dir: finalDir };
  } catch (error) {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
