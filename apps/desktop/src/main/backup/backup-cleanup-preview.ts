import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupCleanupPreview } from '@workbench/shared/backup/backup';
import type { RetentionPolicy } from '@workbench/shared/backup/retention';
import {
  retentionTimestamp,
  selectAutoKeep,
} from '@workbench/shared/backup/retention';
import { readBackupManifest } from './backup-manifest';

/**
 * 预览下一次自动备份后的清理结果：把「即将生成的新备份」计入保留集合，
 * 再套用与宿主相同的 GFS 选择，列出将被移入隔离区的旧自动备份。
 */
export async function previewCleanup(
  targetDir: string,
  retention: RetentionPolicy,
  now = new Date(),
): Promise<BackupCleanupPreview> {
  const items = await fs
    .readdir(targetDir, { withFileTypes: true })
    .catch(() => []);
  const autos: Array<{
    dir: string;
    createdAt: number;
    createdAtIso: string;
    totalBytes: number;
  }> = [];

  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    const dir = path.join(targetDir, item.name);
    const manifest = await readBackupManifest(dir);
    if (!manifest || manifest.kind !== 'auto' || manifest.compatible === false) {
      continue;
    }
    autos.push({
      dir,
      createdAt: retentionTimestamp(manifest.createdAt, item.name, now),
      createdAtIso: manifest.createdAt,
      totalBytes: manifest.totalBytes,
    });
  }
  autos.sort((a, b) => b.createdAt - a.createdAt);

  const keep = selectAutoKeep(
    [{ dir: '<new>', createdAt: now.getTime() }, ...autos],
    retention,
  );
  const remove = autos
    .filter((entry) => !keep.has(entry.dir))
    .map((entry) => ({
      path: entry.dir,
      createdAt: entry.createdAtIso,
      totalBytes: entry.totalBytes,
    }));

  return {
    remove,
    freedBytes: remove.reduce((sum, entry) => sum + entry.totalBytes, 0),
  };
}
