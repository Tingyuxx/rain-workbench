import fs from 'node:fs/promises';
import path from 'node:path';
import type { BackupModuleId } from '@workbench/shared/backup/backup';
import { summarizeOperationManifest } from '@workbench/shared/backup/operation';
import { planRestore } from './backup-restore';
import { planSelectiveRestore } from './backup-restore-selective';
import { writeRestoreMarker } from './backup-restore-startup';

/**
 * 恢复前预检：校验 manifest 与路径安全并写入重启后生效的恢复标记。
 * 传入 modules 时按模块选择性恢复；SHA-256 全量校验留给 restoreOnStartup。
 */
export async function prepareRestorePlan(
  profileDir: string,
  backupDir: string,
  modules?: BackupModuleId[],
): Promise<void> {
  const resolved = path.resolve(backupDir);
  const raw = await fs
    .readFile(path.join(resolved, 'manifest.json'), 'utf8')
    .catch(() => null);
  if (!raw) {
    throw new Error('所选目录不是有效备份（缺少 manifest.json）');
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new Error('备份清单无法解析');
  }
  // 操作快照只包含部分模块，绝不能被通用恢复口当成整库备份覆盖其它模块。
  let effectiveModules = modules;
  if (effectiveModules === undefined) {
    const summary = summarizeOperationManifest(manifest, resolved);
    if (summary) {
      effectiveModules = summary.modules;
    } else if (
      manifest &&
      typeof manifest === 'object' &&
      'operation' in manifest
    ) {
      throw new Error('操作快照恢复必须指定模块');
    }
  }

  if (effectiveModules !== undefined) {
    planSelectiveRestore(
      resolved,
      profileDir,
      manifest,
      'precheck',
      effectiveModules,
    );
  } else {
    planRestore(resolved, profileDir, manifest, 'precheck');
  }
  await writeRestoreMarker(profileDir, {
    backupDir: resolved,
    createdAt: new Date().toISOString(),
    ...(effectiveModules !== undefined ? { modules: effectiveModules } : {}),
  });
}
