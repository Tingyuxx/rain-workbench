import fs from 'node:fs/promises';
import path from 'node:path';
import {
  OPERATION_SNAPSHOT_SEGMENTS,
  summarizeOperationManifest,
} from '@workbench/shared/backup/operation';
import type {
  BackupModuleId,
  OperationSnapshotSummary,
} from '@workbench/shared/backup/backup';
import { prepareRestorePlan } from './backup-restore-prep';

export function operationsRoot(profileDir: string): string {
  return path.join(profileDir, ...OPERATION_SNAPSHOT_SEGMENTS);
}

/** child 是否等于 parent 或位于其内部。 */
export function isInsidePath(parent: string, child: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 校验路径确实位于 operations 目录内，且是一级 op-* 快照。 */
export function resolveOperationPath(
  profileDir: string,
  snapshotPath: string,
): string {
  const root = path.resolve(operationsRoot(profileDir));
  const target = path.resolve(snapshotPath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('路径不在操作快照目录内');
  }
  if (!path.basename(target).startsWith('op-')) {
    throw new Error('不是有效的操作快照');
  }
  return target;
}

async function readManifest(
  snapshotPath: string,
): Promise<unknown | null> {
  const raw = await fs
    .readFile(path.join(snapshotPath, 'manifest.json'), 'utf8')
    .catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** 列出操作快照，按创建时间倒序。 */
export async function listOperationSnapshots(
  profileDir: string,
): Promise<OperationSnapshotSummary[]> {
  const root = operationsRoot(profileDir);
  const items = await fs
    .readdir(root, { withFileTypes: true })
    .catch(() => []);
  const result: OperationSnapshotSummary[] = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('op-')) continue;
    const dir = path.join(root, item.name);
    const manifest = await readManifest(dir);
    const summary = summarizeOperationManifest(manifest, dir);
    if (summary) result.push(summary);
  }
  result.sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) ||
      b.path.localeCompare(a.path),
  );
  return result;
}

/** 读取快照自带的模块列表，供选择性恢复使用。 */
export async function readOperationModules(
  profileDir: string,
  snapshotPath: string,
): Promise<BackupModuleId[]> {
  const target = resolveOperationPath(profileDir, snapshotPath);
  const manifest = await readManifest(target);
  const summary = summarizeOperationManifest(manifest, target);
  if (!summary) throw new Error('操作快照清单无效');
  return summary.modules;
}

/** 删除操作快照（路径必须位于 operations 目录内）。 */
export async function deleteOperationSnapshot(
  profileDir: string,
  snapshotPath: string,
): Promise<void> {
  const target = resolveOperationPath(profileDir, snapshotPath);
  await fs.rm(target, { recursive: true, force: true });
}

/** 用操作快照做选择性恢复：按快照自带模块写恢复标记，避免误清其它模块。 */
export async function restoreOperationSnapshot(
  profileDir: string,
  snapshotPath: string,
): Promise<void> {
  const modules = await readOperationModules(profileDir, snapshotPath);
  await prepareRestorePlan(profileDir, snapshotPath, modules);
}

export interface BackupOperationsControllerOptions {
  profileDir: string;
  assertIdle: () => void;
}

/** 把操作快照的列表 / 恢复 / 删除 / 打开集中到一处，避免 BackupService 膨胀。 */
export class BackupOperationsController {
  constructor(private readonly options: BackupOperationsControllerOptions) {}

  list(): Promise<OperationSnapshotSummary[]> {
    return listOperationSnapshots(this.options.profileDir);
  }

  restore(snapshotPath: string): Promise<void> {
    this.options.assertIdle();
    return restoreOperationSnapshot(this.options.profileDir, snapshotPath);
  }

  remove(snapshotPath: string): Promise<void> {
    this.options.assertIdle();
    return deleteOperationSnapshot(this.options.profileDir, snapshotPath);
  }

  folderPath(snapshotPath: string): string {
    return resolveOperationPath(this.options.profileDir, snapshotPath);
  }
}
