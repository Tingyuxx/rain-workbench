import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupSummary } from '@workbench/shared/backup/backup';
import { readBackupManifest } from './backup-manifest';

/** 扫描备份目录并按创建时间倒序列出有效备份（只认 format=1）。 */
export async function listBackupSummaries(
  targetDir: string,
): Promise<BackupSummary[]> {
  const items = await fs
    .readdir(targetDir, { withFileTypes: true })
    .catch(() => []);
  const summaries: BackupSummary[] = [];

  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    const manifest = await readBackupManifest(path.join(targetDir, item.name));
    if (!manifest) continue;
    summaries.push({
      path: manifest.path,
      kind: manifest.kind,
      createdAt: manifest.createdAt,
      totalBytes: manifest.totalBytes,
      fileCount: manifest.fileCount,
      dbCount: manifest.dbCount,
      durationMs: manifest.durationMs,
      copiedBytes: manifest.copiedBytes,
      copiedFiles: manifest.copiedFiles,
      linkedBytes: manifest.linkedBytes,
      linkedFiles: manifest.linkedFiles,
      mediaMode: manifest.mediaMode,
      appVersion: manifest.appVersion,
      compatible: manifest.compatible,
      format: manifest.format,
      modules: manifest.modules,
    });
  }

  summaries.sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
  );
  return summaries;
}
