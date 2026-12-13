import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  isDatabaseFile,
  isMediaPath,
  makeSkipFilter,
} from '@workbench/shared/backup/exclude';
import { moduleForPath } from '@workbench/shared/backup/modules';
import type {
  BackupModuleId,
  RestoreDiffEntry,
  RestoreDiffSummary,
} from '@workbench/shared/backup/backup';
import {
  planRestore,
  sha256File,
  type RestorePlan,
} from './backup-restore';
import { planSelectiveRestore } from './backup-restore-selective';

/** 大媒体只比大小，避免预览时对 GB 级文件做全量哈希。 */
const DEFAULT_LARGE_MEDIA_BYTES = 8 * 1024 * 1024;
/** 变化项展示上限，防止一次返回过多条目。 */
const DEFAULT_MAX_ENTRIES = 2000;
const DIFF_STAMP = 'diff';

export class RestoreDiffCancelledError extends Error {
  constructor() {
    super('差异预览已取消');
    this.name = 'RestoreDiffCancelledError';
  }
}

export interface RestoreDiffOptions {
  profileDir: string;
  backupDir: string;
  modules?: BackupModuleId[];
  /** 媒体文件达到该大小后只比大小；测试可注入 */
  largeMediaBytes?: number;
  /** 返回的变化条目上限；测试可注入 */
  maxEntries?: number;
  /** 被更新的预览请求取代时中止，避免同一时刻堆叠多次全量扫描 */
  isCancelled?: () => boolean;
}

interface CurrentFile {
  relative: string;
  size: number;
}

interface WalkHooks {
  onError: () => void;
  isCancelled: () => boolean;
}

/** 递归列出 rootAbs 下参与恢复比对的文件（含数据库，不跟随符号链接）。 */
async function walkRoot(
  rootAbs: string,
  rootRel: string,
  skip: (relative: string) => boolean,
  hooks: WalkHooks,
): Promise<CurrentFile[]> {
  const files: CurrentFile[] = [];

  async function visit(dir: string, relDir: string): Promise<void> {
    if (hooks.isCancelled()) throw new RestoreDiffCancelledError();
    let items;
    try {
      items = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      // 目录并发消失属正常；其它读取错误要计入告警，避免静默漏报删除。
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') hooks.onError();
      return;
    }
    for (const item of items) {
      if (hooks.isCancelled()) throw new RestoreDiffCancelledError();
      const rel = relDir ? `${relDir}/${item.name}` : item.name;
      const abs = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        if (skip(rel)) continue;
        await visit(abs, rel);
        continue;
      }
      if (!item.isFile()) continue;
      if (skip(rel)) continue;
      let stat;
      try {
        stat = await fsp.stat(abs);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') hooks.onError();
        continue;
      }
      files.push({ relative: rel, size: stat.size });
    }
  }

  await visit(rootAbs, rootRel);
  return files;
}

function isSelectivePlan(
  plan: RestorePlan,
): plan is RestorePlan & { roots: string[] } {
  return Array.isArray((plan as { roots?: unknown }).roots);
}

/**
 * 计算「该备份 vs 当前 profile」的文件级差异，供恢复前预览。
 * 只读，不修改任何文件。
 */
export async function computeRestoreDiff(
  options: RestoreDiffOptions,
): Promise<RestoreDiffSummary> {
  const isCancelled = options.isCancelled ?? ((): boolean => false);
  const raw = await fsp
    .readFile(path.join(options.backupDir, 'manifest.json'), 'utf8')
    .catch(() => null);
  if (!raw) throw new Error('所选目录不是有效备份（缺少 manifest.json）');

  let manifest: unknown;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new Error('备份清单无法解析');
  }

  const plan =
    options.modules && options.modules.length > 0
      ? planSelectiveRestore(
          options.backupDir,
          options.profileDir,
          manifest,
          DIFF_STAMP,
          options.modules,
        )
      : planRestore(
          options.backupDir,
          options.profileDir,
          manifest,
          DIFF_STAMP,
        );

  const entries = [...plan.files, ...plan.databases];
  const byPath = new Map(entries.map((entry) => [entry.relative, entry]));
  const databasePaths = new Set(
    plan.databases.map((entry) => entry.relative),
  );
  const largeMediaBytes = options.largeMediaBytes ?? DEFAULT_LARGE_MEDIA_BYTES;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;

  let added = 0;
  let modified = 0;
  let deleted = 0;
  let unchanged = 0;
  let unverified = 0;
  let addedBytes = 0;
  let modifiedBytes = 0;
  let deletedBytes = 0;
  const changes: RestoreDiffEntry[] = [];

  for (const entry of entries) {
    if (isCancelled()) throw new RestoreDiffCancelledError();
    const module = moduleForPath(entry.relative);
    const database = databasePaths.has(entry.relative) || undefined;
    let stat: Awaited<ReturnType<typeof fsp.stat>> | null = null;
    let statFailed = false;
    try {
      stat = await fsp.stat(entry.target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') statFailed = true;
    }

    if (statFailed || (stat && !stat.isFile())) {
      modified += 1;
      unverified += 1;
      modifiedBytes += entry.size;
      changes.push({
        relative: entry.relative,
        module,
        status: 'modified',
        backupSize: entry.size,
        database,
        ...(stat ? { currentSize: stat.size } : {}),
      });
      continue;
    }

    if (!stat) {
      added += 1;
      addedBytes += entry.size;
      changes.push({
        relative: entry.relative,
        module,
        status: 'added',
        backupSize: entry.size,
        database,
      });
      continue;
    }

    let changed = stat.size !== entry.size;
    if (!changed) {
      const sizeOnly =
        isMediaPath(entry.relative) &&
        !isDatabaseFile(entry.relative) &&
        stat.size >= largeMediaBytes;
      if (!sizeOnly) {
        try {
          const digest = entry.sha256
            ? await sha256File(entry.target)
            : '';
          changed = !entry.sha256 || digest !== entry.sha256;
        } catch {
          changed = true;
          unverified += 1;
        }
      }
    }

    if (changed) {
      modified += 1;
      modifiedBytes += entry.size;
      changes.push({
        relative: entry.relative,
        module,
        status: 'modified',
        backupSize: entry.size,
        currentSize: stat.size,
        database,
      });
    } else {
      unchanged += 1;
    }
  }

  // 删除判定只扫描恢复实际替换的根：完整恢复替换整个 data/，部分恢复替换所选模块根。
  const roots = isSelectivePlan(plan) ? plan.roots : ['data'];
  const skip = makeSkipFilter(plan.mediaMode, { keepDatabases: true });
  let scanErrors = 0;
  const hooks: WalkHooks = {
    onError: () => {
      scanErrors += 1;
    },
    isCancelled,
  };

  for (const root of roots) {
    const rootAbs = path.join(options.profileDir, ...root.split('/'));
    const current = await walkRoot(rootAbs, root, skip, hooks);
    for (const file of current) {
      if (isCancelled()) throw new RestoreDiffCancelledError();
      if (byPath.has(file.relative)) continue;
      deleted += 1;
      deletedBytes += file.size;
      changes.push({
        relative: file.relative,
        module: moduleForPath(file.relative),
        status: 'deleted',
        currentSize: file.size,
      });
    }
  }

  unverified += scanErrors;

  changes.sort((a, b) => a.relative.localeCompare(b.relative));
  const truncated = changes.length > maxEntries;

  return {
    added,
    modified,
    deleted,
    unchanged,
    addedBytes,
    modifiedBytes,
    deletedBytes,
    unverified,
    truncated,
    entries: truncated ? changes.slice(0, maxEntries) : changes,
  };
}
