import fs from 'node:fs/promises';
import path from 'node:path';
import {
  RESTORABLE_BACKUP_MODULES,
  type BackupMediaMode,
  type BackupModuleId,
} from '@workbench/shared/backup/backup';
import { moduleForPath } from '@workbench/shared/backup/modules';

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
  /** 当前应用是否支持该 manifest 格式 */
  compatible: boolean;
  format: number;
  /** 该备份中可选择性恢复的模块 */
  modules: BackupModuleId[];
}

function collectModules(manifest: Record<string, unknown>): BackupModuleId[] {
  const present = new Set<BackupModuleId>();
  const entries = [
    ...(Array.isArray(manifest.files) ? manifest.files : []),
    ...(Array.isArray(manifest.databases) ? manifest.databases : []),
  ];
  for (const item of entries) {
    const relative = (item as { path?: unknown } | null)?.path;
    if (typeof relative !== 'string') continue;
    present.add(moduleForPath(relative));
  }
  return RESTORABLE_BACKUP_MODULES.filter((id) => present.has(id));
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/**
 * 读取备份目录的 manifest 摘要。格式不兼容时仍返回摘要（compatible=false），
 * 供历史列表展示并提示升级；文件损坏/缺失时返回 null。
 */
export async function readBackupManifest(
  backupDir: string,
): Promise<BackupManifestSummary | null> {
  try {
    const raw = await fs.readFile(path.join(backupDir, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(raw) as Record<string, unknown>;
    const format = Number(manifest.format ?? 0);
    const compatible = format === 1;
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
      totalBytes: Number(manifest.totalBytes ?? 0) || 0,
      fileCount:
        compatible && Array.isArray(manifest.files)
          ? manifest.files.length
          : 0,
      dbCount:
        compatible && Array.isArray(manifest.databases)
          ? manifest.databases.length
          : 0,
      durationMs: optionalNumber(manifest.durationMs),
      copiedBytes: optionalNumber(manifest.copiedBytes),
      copiedFiles: optionalNumber(manifest.copiedFiles),
      linkedBytes: optionalNumber(manifest.linkedBytes),
      linkedFiles: optionalNumber(manifest.linkedFiles),
      compatible,
      format,
      modules: compatible ? collectModules(manifest) : [],
    };
  } catch {
    return null;
  }
}
