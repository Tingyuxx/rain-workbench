import path from 'node:path';
import { z } from 'zod';
import { quarantineBackup } from './backup-cleanup';

export const backupDeleteSchema = z.object({
  targetDir: z.string().min(1),
  path: z.string().min(1),
});

/** 宿主路由 backup.delete：只允许删除备份根目录下的一级 workbench-* 目录。 */
export async function runBackupDelete(
  params: unknown,
): Promise<{ ok: true }> {
  const input = backupDeleteSchema.parse(params);
  const targetDir = path.resolve(input.targetDir);
  const backupDir = path.resolve(input.path);
  if (
    path.dirname(backupDir) !== targetDir ||
    !path.basename(backupDir).startsWith('workbench-')
  ) {
    throw new Error('不是有效的备份目录');
  }
  await quarantineBackup(targetDir, backupDir);
  return { ok: true };
}
