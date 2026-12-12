import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  RESTORABLE_BACKUP_MODULES,
  type BackupModuleId,
} from '@workbench/shared/backup/backup';
import {
  applyRestore,
  planRestore,
  stampForRestore,
  verifyRestorePlan,
} from './backup-restore';
import {
  applySelectiveRestore,
  planSelectiveRestore,
} from './backup-restore-selective';

export const RESTORE_MARKER = '.restore-pending.json';

export interface RestoreMarker {
  backupDir: string;
  createdAt: string;
  /** 存在时按模块选择性恢复；缺省为完整恢复 */
  modules?: BackupModuleId[];
}

export interface RestoreHooks {
  showError?: (message: string) => void;
}

export async function writeRestoreMarker(
  profileDir: string,
  marker: RestoreMarker,
): Promise<void> {
  await fsp.mkdir(profileDir, { recursive: true });
  await fsp.writeFile(
    path.join(profileDir, RESTORE_MARKER),
    `${JSON.stringify(marker, null, 2)}\n`,
    'utf8',
  );
}

export async function readRestoreMarker(
  profileDir: string,
): Promise<RestoreMarker | null> {
  try {
    const raw = await fsp.readFile(
      path.join(profileDir, RESTORE_MARKER),
      'utf8',
    );
    const parsed = JSON.parse(raw) as Partial<RestoreMarker>;
    if (typeof parsed.backupDir !== 'string' || !parsed.backupDir) return null;
    const rawModules = parsed.modules;
    const modules =
      rawModules === undefined
        ? undefined
        : Array.isArray(rawModules)
          ? rawModules.filter(
              (id): id is BackupModuleId =>
                typeof id === 'string' &&
                RESTORABLE_BACKUP_MODULES.includes(id as BackupModuleId),
            )
          : // 字段存在但不是数组视为损坏，保留空数组以阻止退化为完整恢复
            [];
    return {
      backupDir: parsed.backupDir,
      createdAt: String(parsed.createdAt ?? ''),
      // 字段存在但为空/全部非法时保留空数组，避免退化为完整恢复
      ...(modules !== undefined ? { modules } : {}),
    };
  } catch {
    return null;
  }
}

export async function clearRestoreMarker(profileDir: string): Promise<void> {
  await fsp.rm(path.join(profileDir, RESTORE_MARKER), { force: true });
}

/**
 * 启动时若存在恢复标记：校验 → 替换数据 → 删除标记。
 * 失败时回滚并提示，继续用旧数据启动。
 */
export async function restoreOnStartup(
  profileDir: string,
  hooks: RestoreHooks = {},
): Promise<boolean> {
  const marker = await readRestoreMarker(profileDir);
  if (!marker) return false;

  try {
    const manifestRaw = await fsp.readFile(
      path.join(marker.backupDir, 'manifest.json'),
      'utf8',
    );
    const manifest = JSON.parse(manifestRaw) as unknown;
    if (marker.modules !== undefined) {
      const plan = planSelectiveRestore(
        marker.backupDir,
        profileDir,
        manifest,
        stampForRestore(),
        marker.modules,
      );
      await verifyRestorePlan(plan);
      await applySelectiveRestore(profileDir, plan);
    } else {
      const plan = planRestore(
        marker.backupDir,
        profileDir,
        manifest,
        stampForRestore(),
      );
      await verifyRestorePlan(plan);
      await applyRestore(profileDir, plan);
    }
    await clearRestoreMarker(profileDir);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    hooks.showError?.(`恢复备份失败：${message}\n将继续使用原有数据启动。`);
    await clearRestoreMarker(profileDir).catch(() => {});
    return false;
  }
}
