import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupMediaMode } from '@workbench/shared/backup/backup';

export interface BackupManifestSummary {
  path: string;
  kind: 'auto' | 'manual';
  createdAt: string;
  appVersion?: string;
  mediaMode?: BackupMediaMode;
  totalBytes: number;
  fileCount: number;
  dbCount: number;
  durationMs?: number;
  copiedBytes?: number;
  copiedFiles?: number;
  linkedBytes?: number;
  linkedFiles?: number;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/** 读取备份目录的 manifest 摘要；格式不支持或损坏时返回 null。 */
export async function readBackupManifest(
  backupDir: string,
): Promise<BackupManifestSummary | null> {
  try {
    const raw = await fs.readFile(path.join(backupDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    if (manifest.format !== 1) return null;
    const mediaMode =
      manifest.mediaMode === 'all' ||
      manifest.mediaMode === 'no-videos' ||
      manifest.mediaMode === 'data-only'
        ? manifest.mediaMode
        : undefined;
    return {
      path: backupDir,
      kind: manifest.kind === 'auto' ? 'auto' : 'manual',
      createdAt: String(manifest.createdAt ?? ''),
      appVersion:
        typeof manifest.appVersion === 'string'
          ? manifest.appVersion
          : undefined,
      mediaMode,
      totalBytes: Number(manifest.totalBytes ?? 0),
      fileCount: Array.isArray(manifest.files) ? manifest.files.length : 0,
      dbCount: Array.isArray(manifest.databases)
        ? manifest.databases.length
        : 0,
      durationMs: optionalNumber(manifest.durationMs),
      copiedBytes: optionalNumber(manifest.copiedBytes),
      copiedFiles: optionalNumber(manifest.copiedFiles),
      linkedBytes: optionalNumber(manifest.linkedBytes),
      linkedFiles: optionalNumber(manifest.linkedFiles),
    };
  } catch {
    return null;
  }
}
