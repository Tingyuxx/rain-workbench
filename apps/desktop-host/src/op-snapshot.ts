import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '@workbench/storage';
import { makeSkipFilter } from '@workbench/shared/backup/exclude';
import { moduleForPath, moduleRoots } from '@workbench/shared/backup/modules';
import {
  OPERATION_SNAPSHOT_SEGMENTS,
  summarizeOperationManifest,
} from '@workbench/shared/backup/operation';
import type {
  BackupModuleId,
  OperationSnapshotSummary,
} from '@workbench/shared/backup/backup';
import { findDbFiles, snapshotDatabase } from './backup-db';
import { sha256File, walkFiles, type BackedUpFile } from './backup-files';

/** 操作快照默认保留份数。 */
export const MAX_OPERATION_SNAPSHOTS = 20;

export interface CreateOperationSnapshotInput {
  profileDir: string;
  modules: BackupModuleId[];
  trigger: string;
  label: string;
  appVersion?: string;
  now?: Date;
  maxKeep?: number;
}

export interface OperationSnapshotResult {
  path: string;
  summary: OperationSnapshotSummary;
}

export function operationSnapshotsDir(profileDir: string): string {
  return path.join(profileDir, ...OPERATION_SNAPSHOT_SEGMENTS);
}

function stamp(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

// 同进程内串行执行，避免并发快照与清理互相踩踏。
let queue: Promise<unknown> = Promise.resolve();

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function prune(
  root: string,
  maxKeep: number,
  keepName: string,
): Promise<void> {
  const items = await fsp
    .readdir(root, { withFileTypes: true })
    .catch(() => []);
  // 进程崩溃可能留下未改名的临时目录；prune 在改名之后执行，可安全清理。
  for (const item of items) {
    if (item.isDirectory() && item.name.startsWith('.tmp-')) {
      await fsp
        .rm(path.join(root, item.name), { recursive: true, force: true })
        .catch(() => {});
    }
  }
  const dirs = items
    .filter((item) => item.isDirectory() && item.name.startsWith('op-'))
    .map((item) => item.name)
    .sort();
  let remaining = dirs.length - maxKeep;
  if (remaining <= 0) return;
  for (const name of dirs) {
    if (remaining <= 0) break;
    if (name === keepName) continue;
    await fsp
      .rm(path.join(root, name), { recursive: true, force: true })
      .catch(() => {});
    remaining -= 1;
  }
}

/**
 * 在危险操作前，对受影响模块做一次快照并原子落盘。
 * 失败会抛出，调用方应据此中止后续操作。
 */
export async function createOperationSnapshot(
  input: CreateOperationSnapshotInput,
): Promise<OperationSnapshotResult> {
  const modules = [...new Set(input.modules)];
  if (modules.length === 0) throw new Error('操作快照缺少模块');
  const now = input.now ?? new Date();
  const maxKeep = input.maxKeep ?? MAX_OPERATION_SNAPSHOTS;

  return runExclusive(async () => {
    const root = operationSnapshotsDir(input.profileDir);
    await fsp.mkdir(root, { recursive: true });

    const name = `op-${stamp(now)}-${crypto.randomUUID().slice(0, 8)}`;
    const tmp = path.join(root, `.tmp-${name}`);
    const profileTmp = path.join(tmp, 'profile');
    const dbTmp = path.join(tmp, 'db');
    await fsp.mkdir(profileTmp, { recursive: true });
    await fsp.mkdir(dbTmp, { recursive: true });
    const startedAt = Date.now();

    try {
      const roots = modules.flatMap((id) => moduleRoots(id));
      if (roots.length === 0) throw new Error('操作快照模块没有可识别的数据根');
      // 目录本身没有结尾斜杠，不能直接用 moduleForPath 判断；按模块根前缀保留祖先与子路径。
      const inScope = (relative: string): boolean =>
        roots.some(
          (root) =>
            relative === root ||
            relative.startsWith(`${root}/`) ||
            root.startsWith(`${relative}/`),
        );
      const skip = makeSkipFilter('all');
      const sources = await walkFiles(
        input.profileDir,
        (relative) => skip(relative) || !inScope(relative),
      );

      const files: BackedUpFile[] = [];
      for (const source of sources) {
        const target = path.join(profileTmp, ...source.relative.split('/'));
        await fsp.mkdir(path.dirname(target), { recursive: true });
        await fsp.copyFile(source.absolute, target);
        // 复制期间源文件可能被改写，size/sha 一律以副本为准，避免快照无法校验。
        const copied = await fsp.stat(target);
        files.push({
          path: source.relative,
          size: copied.size,
          mtimeMs: source.mtimeMs,
          sha256: await sha256File(target),
        });
      }

      const dbRels = (await findDbFiles(input.profileDir, 'all')).filter(
        (relative) => modules.includes(moduleForPath(relative)),
      );
      const databases: Array<{
        path: string;
        size: number;
        sha256: string;
        integrity: 'ok';
      }> = [];
      for (const relative of dbRels) {
        const snapshot = await snapshotDatabase(
          path.join(input.profileDir, ...relative.split('/')),
          path.join(dbTmp, ...relative.split('/')),
          relative,
        );
        databases.push({ path: relative, ...snapshot });
      }

      if (files.length === 0 && databases.length === 0) {
        throw new Error('操作快照为空：未找到所选模块的数据');
      }

      const totalBytes =
        files.reduce((sum, file) => sum + file.size, 0) +
        databases.reduce((sum, db) => sum + db.size, 0);

      const manifest = {
        format: 1 as const,
        kind: 'manual' as const,
        appVersion: input.appVersion ?? '',
        createdAt: now.toISOString(),
        media: true,
        mediaMode: 'all' as const,
        durationMs: Date.now() - startedAt,
        copiedBytes: totalBytes,
        copiedFiles: files.length,
        linkedBytes: 0,
        linkedFiles: 0,
        totalBytes,
        databases,
        files,
        excluded: [],
        operation: {
          trigger: input.trigger,
          label: input.label,
          modules,
        },
      };

      await atomicWriteFile(
        path.join(tmp, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );

      const finalPath = path.join(root, name);
      await fsp.rename(tmp, finalPath);
      await prune(root, maxKeep, path.basename(finalPath));

      const summary = summarizeOperationManifest(manifest, finalPath);
      if (!summary) throw new Error('操作快照清单无效');
      return { path: finalPath, summary };
    } catch (error) {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  });
}

/** 列出操作快照，按创建时间倒序。 */
export async function listOperationSnapshots(
  profileDir: string,
): Promise<OperationSnapshotSummary[]> {
  const root = operationSnapshotsDir(profileDir);
  const items = await fsp
    .readdir(root, { withFileTypes: true })
    .catch(() => []);
  const result: OperationSnapshotSummary[] = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('op-')) continue;
    const dir = path.join(root, item.name);
    const raw = await fsp
      .readFile(path.join(dir, 'manifest.json'), 'utf8')
      .catch(() => null);
    if (!raw) continue;
    let manifest: unknown;
    try {
      manifest = JSON.parse(raw);
    } catch {
      continue;
    }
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

/** 删除指定操作快照；拒绝 operations 目录之外的路径。 */
export async function deleteOperationSnapshot(
  profileDir: string,
  snapshotPath: string,
): Promise<void> {
  const root = path.resolve(operationSnapshotsDir(profileDir));
  const target = path.resolve(snapshotPath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('路径不在操作快照目录内');
  }
  if (!path.basename(target).startsWith('op-')) {
    throw new Error('不是有效的操作快照');
  }
  await fsp.rm(target, { recursive: true, force: true });
}
