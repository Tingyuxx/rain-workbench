import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  RESTORABLE_BACKUP_MODULES,
  type BackupModuleId,
} from '@workbench/shared/backup/backup';
import { moduleForPath, moduleRoot } from '@workbench/shared/backup/modules';
import {
  copyStrict,
  planRestore,
  removeSafetyBackups,
  type RestorePlan,
} from './backup-restore';

export interface SelectiveRestorePlan extends RestorePlan {
  modules: BackupModuleId[];
  /** 受影响的 profile 相对根目录（data/<store>） */
  roots: string[];
}

/** 生成按模块恢复计划：只保留选中模块的文件与数据库。 */
export function planSelectiveRestore(
  backupDir: string,
  profileDir: string,
  manifest: unknown,
  stamp: string,
  modules: BackupModuleId[],
): SelectiveRestorePlan {
  if (modules.length === 0) throw new Error('请至少选择一个恢复模块');
  const allowed = new Set<BackupModuleId>();
  for (const id of modules) {
    if (!RESTORABLE_BACKUP_MODULES.includes(id)) {
      throw new Error(`不支持部分恢复的模块：${id}`);
    }
    allowed.add(id);
  }

  const full = planRestore(backupDir, profileDir, manifest, stamp);
  const files = full.files.filter((entry) =>
    allowed.has(moduleForPath(entry.relative)),
  );
  const databases = full.databases.filter((entry) =>
    allowed.has(moduleForPath(entry.relative)),
  );
  const present = new Set(
    [...files, ...databases].map((entry) => moduleForPath(entry.relative)),
  );
  const missing = modules.filter((id) => !present.has(id));
  if (missing.length > 0) {
    throw new Error(`备份不包含所选模块：${missing.join('、')}`);
  }
  const roots = [
    ...new Set(
      [...files, ...databases]
        .map((entry) => moduleRoot(entry.relative))
        .filter((root): root is string => Boolean(root)),
    ),
  ];

  return { ...full, files, databases, modules: [...modules], roots };
}

/**
 * 按模块替换：只把选中模块的当前数据移入安全副本，再写回备份内容；
 * 未选模块完全不动。失败时删除新写入目录并把安全副本移回。
 */
export async function applySelectiveRestore(
  profileDir: string,
  plan: SelectiveRestorePlan,
): Promise<void> {
  const safety = path.join(profileDir, plan.safetyName);
  await removeSafetyBackups(profileDir);
  await fsp.mkdir(safety, { recursive: true });

  const savedPath = (root: string): string =>
    path.join(safety, 'data', ...root.split('/').slice(1));
  const livePath = (root: string): string =>
    path.join(profileDir, ...root.split('/'));

  const moved: string[] = [];
  const absent: string[] = [];
  try {
    for (const root of plan.roots) {
      const live = livePath(root);
      const exists = await fsp.stat(live).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          // 只有确实不存在才视为 absent；权限等错误必须中止，避免误删
          if (error.code === 'ENOENT') return false;
          throw error;
        },
      );
      if (!exists) {
        absent.push(root);
        continue;
      }
      const saved = savedPath(root);
      await fsp.mkdir(path.dirname(saved), { recursive: true });
      await fsp.rename(live, saved);
      moved.push(root);
    }

    for (const entry of [...plan.files, ...plan.databases]) {
      await copyStrict(entry.source, entry.target);
    }

    if (plan.modules.includes('media') && plan.mediaMode !== 'all') {
      const rel =
        plan.mediaMode === 'no-videos'
          ? ['media-store', 'media', 'videos']
          : ['media-store', 'media'];
      const source = path.join(safety, 'data', ...rel);
      const target = path.join(profileDir, 'data', ...rel);
      const hasMedia = await fsp
        .stat(source)
        .then((stat) => stat.isDirectory())
        .catch(() => false);
      if (hasMedia) await fsp.cp(source, target, { recursive: true });
    }

    if (plan.modules.includes('media')) {
      await fsp.rm(
        path.join(profileDir, 'data', 'media-store', 'media', '.reconciled-at'),
        { force: true },
      );
    }
  } catch (error) {
    // 只删除实际移动过或原本不存在（可能已写入）的模块；未处理的现有目录绝不能删
    for (const root of [...moved, ...absent]) {
      await fsp
        .rm(livePath(root), { recursive: true, force: true })
        .catch(() => {});
    }
    const rollbackFailures: string[] = [];
    for (const root of moved) {
      const live = livePath(root);
      const restored = await fsp
        .mkdir(path.dirname(live), { recursive: true })
        .then(() => fsp.rename(savedPath(root), live))
        .then(() => true, () => false);
      if (!restored) rollbackFailures.push(root);
    }
    if (rollbackFailures.length > 0) {
      throw new Error(
        `恢复失败且以下模块未能回滚：${rollbackFailures.join('、')}；` +
          '请从安全副本手动恢复',
        { cause: error },
      );
    }
    throw error;
  }
}
