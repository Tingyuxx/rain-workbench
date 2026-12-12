import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { atomicWriteFile } from '@workbench/storage';
import type {
  BackupMediaMode,
  BackupModuleId,
  BackupProgress,
} from '@workbench/shared/backup/backup';
import { BackupModuleTracker } from './backup-modules';
import {
  EXCLUDED_PATTERNS,
  isExcludedPath,
  isMediaPath,
  isVideoPath,
} from './backup-exclude';
import {
  BackupCancelledError,
  copyFiles,
  shouldLink,
  walkFiles,
  type BackedUpFile,
  type PreviousFiles,
} from './backup-files';
import { findDbFiles, snapshotDatabase } from './backup-db';
import {
  cleanupAutoBackups,
  cleanupStaleTemp,
  uniqueDir,
} from './backup-cleanup';
import { ensureSpace, type FreeBytesProbe } from './backup-space';

export interface BackupCreateInput {
  profileDir: string;
  targetDir: string;
  kind: 'auto' | 'manual';
  appVersion: string;
  mediaMode?: BackupMediaMode;
  retainDaily?: number;
  retainWeekly?: number;
  retainMonthly?: number;
}

export interface BackupManifest {
  format: 1;
  kind: 'auto' | 'manual';
  appVersion: string;
  createdAt: string;
  media: boolean;
  mediaMode: BackupMediaMode;
  /** 本份硬链接复用的上一份备份目录名（仅记录） */
  linkDest?: string;
  durationMs: number;
  copiedBytes: number;
  copiedFiles: number;
  linkedBytes: number;
  linkedFiles: number;
  totalBytes: number;
  databases: Array<{
    path: string;
    size: number;
    sha256: string;
    integrity: 'ok';
  }>;
  files: BackedUpFile[];
  excluded: string[];
}

export interface BackupResult {
  path: string;
  kind: 'auto' | 'manual';
  createdAt: string;
  totalBytes: number;
  fileCount: number;
  dbCount: number;
  /** 本次移入隔离区的旧备份原路径 */
  removed: string[];
  /** 本次从隔离区物理删除的条目数 */
  purged: number;
  /** 为腾空间而永久删除的旧自动备份路径 */
  evicted: string[];
}

export interface BackupHooks {
  onProgress?: (progress: BackupProgress) => void;
  isCancelled?: () => boolean;
  /** 测试注入：返回目标盘可用字节；不传则使用 statfs */
  spaceProbe?: FreeBytesProbe;
}

const DEFAULT_RETAIN_DAILY = 7;
const DEFAULT_RETAIN_WEEKLY = 4;
const DEFAULT_RETAIN_MONTHLY = 6;

// 宿主内互斥：同一时刻只允许一个备份流程（含清理）。
let inFlight = false;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function timestamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** child 是否等于 parent 或位于 parent 之内。 */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * 选择上一份可复用备份：targetDir 内 format=1、媒体模式一致、createdAt 最新。
 * 返回其文件索引，供未变文件硬链接。
 */
async function findPreviousBackup(
  targetDir: string,
  mediaMode: BackupMediaMode,
): Promise<(PreviousFiles & { dirName: string }) | null> {
  let items;
  try {
    items = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return null;
  }
  const candidates: Array<{
    name: string;
    createdAt: number;
    manifest: BackupManifest;
  }> = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    try {
      const raw = await fsp.readFile(
        path.join(targetDir, item.name, 'manifest.json'),
        'utf8',
      );
      const manifest = JSON.parse(raw) as BackupManifest;
      if (manifest.format !== 1) continue;
      const manifestMode =
        manifest.mediaMode ?? (manifest.media === false ? 'data-only' : 'all');
      if (manifestMode !== mediaMode) continue;
      candidates.push({
        name: item.name,
        createdAt: new Date(manifest.createdAt ?? 0).getTime(),
        manifest,
      });
    } catch {
      // 忽略无 manifest 或损坏的目录
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.createdAt - a.createdAt);
  const best = candidates[0];
  const files = new Map<string, BackedUpFile>();
  for (const file of best.manifest.files ?? []) {
    files.set(file.path, file);
  }
  return {
    dirName: best.name,
    root: path.join(targetDir, best.name, 'profile'),
    files,
  };
}

export const backupCreateSchema = z.object({
  targetDir: z.string().min(1),
  kind: z.enum(['auto', 'manual']),
  appVersion: z.string().min(1),
  mediaMode: z
    .enum(['all', 'no-videos', 'data-only'])
    .optional()
    .default('all'),
  retainDaily: z
    .number()
    .int()
    .min(1)
    .max(30)
    .optional()
    .default(DEFAULT_RETAIN_DAILY),
  retainWeekly: z
    .number()
    .int()
    .min(0)
    .max(52)
    .optional()
    .default(DEFAULT_RETAIN_WEEKLY),
  retainMonthly: z
    .number()
    .int()
    .min(0)
    .max(24)
    .optional()
    .default(DEFAULT_RETAIN_MONTHLY),
});

export function isBackingUp(): boolean {
  return inFlight;
}

/**
 * 执行一次备份：临时目录 → 扫描/空间预检 → 复制文件（未变硬链接）→
 * 数据库快照 → 写 manifest → 原子 rename → 清理 auto 旧备份。
 */
export async function createBackup(
  input: BackupCreateInput,
  hooks: BackupHooks = {},
): Promise<BackupResult> {
  if (inFlight) throw new Error('已有备份正在进行，请稍后再试');
  inFlight = true;
  const startedAt = Date.now();
  try {
    const profileDir = path.resolve(input.profileDir);
    const targetDir = path.resolve(input.targetDir);
    if (isInside(profileDir, targetDir)) {
      throw new Error('备份目录不能位于 profile 内部');
    }
    await fsp.mkdir(targetDir, { recursive: true });
    await cleanupStaleTemp(targetDir);

    const mediaMode = input.mediaMode ?? 'all';
    const retention = {
      daily: input.retainDaily ?? DEFAULT_RETAIN_DAILY,
      weekly: input.retainWeekly ?? DEFAULT_RETAIN_WEEKLY,
      monthly: input.retainMonthly ?? DEFAULT_RETAIN_MONTHLY,
    };
    const now = new Date();
    const stamp = timestamp(now);
    const tmpRoot = path.join(targetDir, `.workbench-tmp-${stamp}`);
    const profileTmp = path.join(tmpRoot, 'profile');
    const dbTmp = path.join(tmpRoot, 'db');
    await fsp.mkdir(profileTmp, { recursive: true });
    await fsp.mkdir(dbTmp, { recursive: true });

    const isSkipped = (rel: string): boolean =>
      isExcludedPath(rel) ||
      (mediaMode === 'data-only' && isMediaPath(rel)) ||
      (mediaMode === 'no-videos' && isVideoPath(rel));

    let evicted: string[] = [];
    try {
      // 1) 扫描文件，找上一份可复用备份，估算实际需复制的字节
      const sources = await walkFiles(profileDir, isSkipped);
      const prev = await findPreviousBackup(targetDir, mediaMode);
      const dbFiles = await findDbFiles(profileDir, mediaMode);
      const modules = new BackupModuleTracker();
      for (const file of sources) modules.addTotal(file.relative, file.size);
      let dbSourceBytes = 0;
      for (const rel of dbFiles) {
        const stat = await fsp
          .stat(path.join(profileDir, rel))
          .catch(() => null);
        if (!stat) continue;
        dbSourceBytes += stat.size;
        modules.addTotal(rel, stat.size);
      }
      const copyBytes = sources.reduce(
        (sum, file) => (shouldLink(file, prev) ? sum : sum + file.size),
        0,
      );
      const space = await ensureSpace(targetDir, copyBytes + dbSourceBytes, {
        probe: hooks.spaceProbe,
        now,
        protectDirs: prev ? [path.join(targetDir, prev.dirName)] : [],
      });
      evicted = space.evicted;

      // 进度上报（复制阶段节流：200ms 或每 50 个文件）
      const bytesTotal =
        sources.reduce((sum, file) => sum + file.size, 0) + dbSourceBytes;
      let filesDone = 0;
      let bytesDone = 0;
      let lastEmit = 0;
      let currentModule: BackupModuleId | undefined;
      const emit = (
        phase: BackupProgress['phase'],
        currentPath?: string,
        force = false,
      ): void => {
        if (!hooks.onProgress) return;
        const nowMs = Date.now();
        if (
          !force &&
          phase === 'copy' &&
          nowMs - lastEmit < 200 &&
          filesDone % 50 !== 0
        ) {
          return;
        }
        lastEmit = nowMs;
        hooks.onProgress({
          phase,
          filesDone,
          filesTotal: sources.length + dbFiles.length,
          bytesDone,
          bytesTotal,
          currentPath,
          currentModule,
          modules: modules.snapshot(),
        });
      };
      emit('scan', undefined, true);

      // 2) 复制文件（未变文件硬链接复用上一份）
      const copyResult = await copyFiles(sources, profileTmp, prev, {
        isCancelled: hooks.isCancelled,
        onFileDone: (file) => {
          filesDone += 1;
          bytesDone += file.size;
          currentModule = modules.addDone(file.relative, file.size);
          emit('copy', file.relative);
        },
      });
      const files = copyResult.files;

      // 3) 再对每个数据库做一致性快照
      const databases: BackupManifest['databases'] = [];
      for (const rel of dbFiles) {
        if (hooks.isCancelled?.()) throw new BackupCancelledError();
        const snapshot = await snapshotDatabase(
          path.join(profileDir, rel),
          path.join(dbTmp, rel),
          rel,
        );
        databases.push({ path: rel, ...snapshot });
        filesDone += 1;
        bytesDone += snapshot.size;
        currentModule = modules.addDone(rel, snapshot.size);
        emit('db', rel, true);
      }
      emit('finalize', undefined, true);

      const totalBytes =
        files.reduce((sum, file) => sum + file.size, 0) +
        databases.reduce((sum, db) => sum + db.size, 0);

      const manifest: BackupManifest = {
        format: 1,
        kind: input.kind,
        appVersion: input.appVersion,
        createdAt: now.toISOString(),
        media: mediaMode !== 'data-only',
        mediaMode,
        linkDest: prev?.dirName,
        durationMs: Date.now() - startedAt,
        copiedBytes: copyResult.copiedBytes,
        copiedFiles: copyResult.copiedFiles,
        linkedBytes: copyResult.linkedBytes,
        linkedFiles: copyResult.linkedFiles,
        totalBytes,
        databases,
        files,
        excluded: EXCLUDED_PATTERNS,
      };
      await atomicWriteFile(
        path.join(tmpRoot, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );

      const finalDir = await uniqueDir(targetDir, `workbench-${stamp}`);
      await fsp.rename(tmpRoot, finalDir);

      // 备份已原子落盘；清理失败不影响本次备份成功
      let cleanup: { removed: string[]; purged: number } = {
        removed: [],
        purged: 0,
      };
      try {
        cleanup = await cleanupAutoBackups(targetDir, retention, now, finalDir);
      } catch (error) {
        console.error('[backup] 清理旧备份失败：', error);
      }

      return {
        path: finalDir,
        kind: input.kind,
        createdAt: manifest.createdAt,
        totalBytes,
        fileCount: files.length,
        dbCount: databases.length,
        removed: cleanup.removed,
        purged: cleanup.purged,
        evicted,
      };
    } catch (error) {
      await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
      if (evicted.length > 0) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `空间不足已清理 ${evicted.length} 份最旧自动备份，` +
            `但本次备份仍失败：${message}`,
          { cause: error },
        );
      }
      throw error;
    }
  } finally {
    inFlight = false;
  }
}
