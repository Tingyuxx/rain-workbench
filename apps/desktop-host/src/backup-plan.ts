import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type {
  BackupMediaMode,
  BackupPreviewStats,
} from '@workbench/shared/backup/backup';
import {
  isExcludedPath,
  isMediaPath,
  isVideoPath,
} from './backup-exclude';
import { findDbFiles } from './backup-db';
import {
  shouldLink,
  walkFiles,
  type BackedUpFile,
  type PreviousFiles,
  type SourceFile,
} from './backup-files';

interface BackupManifestBrief {
  format?: number;
  mediaMode?: BackupMediaMode;
  media?: boolean;
  createdAt?: string;
  files?: BackedUpFile[];
}

export interface BackupDatabaseSource {
  relative: string;
  size: number;
}

export interface BackupScanPlan {
  sources: SourceFile[];
  prev: (PreviousFiles & { dirName: string }) | null;
  databases: BackupDatabaseSource[];
  stats: BackupPreviewStats;
}

/** 生成与备份一致的跳过规则（排除项 + 媒体三态）。 */
export function makeSkipFilter(
  mediaMode: BackupMediaMode,
): (relative: string) => boolean {
  return (relative) =>
    isExcludedPath(relative) ||
    (mediaMode === 'data-only' && isMediaPath(relative)) ||
    (mediaMode === 'no-videos' && isVideoPath(relative));
}

/**
 * 选择上一份可复用备份：targetDir 内 format=1、媒体模式一致、createdAt 最新。
 * 返回其文件索引，供未变文件硬链接。
 */
export async function findPreviousBackup(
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
    manifest: BackupManifestBrief;
  }> = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    try {
      const raw = await fsp.readFile(
        path.join(targetDir, item.name, 'manifest.json'),
        'utf8',
      );
      const manifest = JSON.parse(raw) as BackupManifestBrief;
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

/** 扫描待备份文件并统计新增/修改/复用，供备份与预览共用。 */
export async function scanBackupPlan(
  profileDir: string,
  targetDir: string,
  mediaMode: BackupMediaMode,
  options: { verifyReuse?: boolean } = {},
): Promise<BackupScanPlan> {
  const sources = await walkFiles(profileDir, makeSkipFilter(mediaMode));
  const prev = await findPreviousBackup(targetDir, mediaMode);
  const dbFiles = await findDbFiles(profileDir, mediaMode);
  const databases: BackupDatabaseSource[] = [];
  for (const relative of dbFiles) {
    const stat = await fsp
      .stat(path.join(profileDir, relative))
      .catch(() => null);
    if (!stat) throw new Error(`数据库文件不可读：${relative}`);
    databases.push({ relative, size: stat.size });
  }

  let newFiles = 0;
  let changedFiles = 0;
  let reusedFiles = 0;
  let copyBytes = 0;
  let reusedBytes = 0;
  for (const file of sources) {
    const reusable = shouldLink(file, prev);
    if (reusable) {
      // 预览时确认上一份文件仍在，避免被手工清理后统计失真
      const stillThere =
        !options.verifyReuse ||
        (await fsp
          .stat(reusable.prevFile)
          .then(() => true)
          .catch(() => false));
      if (stillThere) {
        reusedFiles += 1;
        reusedBytes += file.size;
        continue;
      }
    }
    if (prev?.files.has(file.relative)) changedFiles += 1;
    else newFiles += 1;
    copyBytes += file.size;
  }
  const dbBytes = databases.reduce((sum, item) => sum + item.size, 0);

  return {
    sources,
    prev,
    databases,
    stats: {
      filesTotal: sources.length,
      newFiles,
      changedFiles,
      reusedFiles,
      copyBytes,
      reusedBytes,
      dbCount: databases.length,
      dbBytes,
      bytesTotal: copyBytes + reusedBytes + dbBytes,
    },
  };
}

export const backupPreviewSchema = z.object({
  targetDir: z.string().min(1),
  mediaMode: z
    .enum(['all', 'no-videos', 'data-only'])
    .optional()
    .default('all'),
});

/** 宿主路由 backup.preview：只读扫描，不创建临时目录。 */
export async function runBackupPreview(
  params: unknown,
  profileDir: string,
): Promise<BackupPreviewStats> {
  const input = backupPreviewSchema.parse(params);
  const plan = await scanBackupPlan(
    profileDir,
    path.resolve(input.targetDir),
    input.mediaMode,
    { verifyReuse: true },
  );
  return plan.stats;
}
