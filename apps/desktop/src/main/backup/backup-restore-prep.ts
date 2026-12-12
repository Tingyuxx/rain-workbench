import fs from 'node:fs/promises';
import path from 'node:path';
import { planRestore, writeRestoreMarker } from './backup-restore';

/**
 * 恢复前预检：校验 manifest 与路径安全并写入重启后生效的恢复标记。
 * SHA-256 全量校验留给下次启动的 restoreOnStartup。
 */
export async function prepareRestorePlan(
  profileDir: string,
  backupDir: string,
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
  planRestore(resolved, profileDir, manifest, 'precheck');
  await writeRestoreMarker(profileDir, {
    backupDir: resolved,
    createdAt: new Date().toISOString(),
  });
}
