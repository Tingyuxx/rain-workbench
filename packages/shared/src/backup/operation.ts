import {
  RESTORABLE_BACKUP_MODULES,
  type BackupModuleId,
  type OperationSnapshotSummary,
} from './backup';
import { moduleForPath } from './modules';

/** 操作快照在 profile 内的相对目录段。 */
export const OPERATION_SNAPSHOT_SEGMENTS = ['data', 'backup', 'operations'];

function toModules(value: unknown): BackupModuleId[] | null {
  if (!Array.isArray(value)) return null;
  const modules: BackupModuleId[] = [];
  for (const id of value) {
    if (
      typeof id !== 'string' ||
      !RESTORABLE_BACKUP_MODULES.includes(id as BackupModuleId)
    ) {
      return null;
    }
    if (!modules.includes(id as BackupModuleId)) {
      modules.push(id as BackupModuleId);
    }
  }
  return modules.length > 0 ? modules : null;
}

/** 从快照条目推导模块（旧快照没有 operation.modules 时使用）。 */
function deriveModules(
  files: unknown,
  databases: unknown,
): BackupModuleId[] {
  const present = new Set<BackupModuleId>();
  const entries = [...(Array.isArray(files) ? files : []), ...(Array.isArray(databases) ? databases : [])];
  for (const item of entries) {
    const relative = (item as { path?: unknown } | null)?.path;
    if (typeof relative !== 'string') continue;
    present.add(moduleForPath(relative));
  }
  return RESTORABLE_BACKUP_MODULES.filter((id) => present.has(id));
}

/**
 * 把操作快照的 manifest 解析成摘要；格式不符或缺少操作信息时返回 null。
 * 纯函数，宿主与主进程共用。
 */
export function summarizeOperationManifest(
  manifest: unknown,
  snapshotPath: string,
): OperationSnapshotSummary | null {
  if (!manifest || typeof manifest !== 'object') return null;
  const record = manifest as Record<string, unknown>;
  if (record.format !== 1) return null;
  const operation = record.operation as Record<string, unknown> | undefined;
  if (
    !operation ||
    typeof operation.trigger !== 'string' ||
    typeof operation.label !== 'string'
  ) {
    return null;
  }

  const files = Array.isArray(record.files) ? record.files : [];
  const databases = Array.isArray(record.databases) ? record.databases : [];
  const modules =
    toModules(operation.modules) ?? deriveModules(files, databases);
  if (modules.length === 0) return null;

  const sumSizes = (items: unknown[]): number =>
    items.reduce<number>((sum, item) => {
      const size = (item as { size?: unknown } | null)?.size;
      return sum + (typeof size === 'number' && Number.isFinite(size) ? size : 0);
    }, 0);

  const totalBytes =
    typeof record.totalBytes === 'number' && Number.isFinite(record.totalBytes)
      ? record.totalBytes
      : sumSizes(files) + sumSizes(databases);

  return {
    path: snapshotPath,
    createdAt:
      typeof record.createdAt === 'string' ? record.createdAt : '',
    trigger: operation.trigger,
    label: operation.label,
    modules,
    totalBytes,
    fileCount: files.length,
    dbCount: databases.length,
  };
}
