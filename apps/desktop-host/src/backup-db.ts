import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BackupMediaMode } from '@workbench/shared/backup/backup';
import {
  isDatabaseFile,
  isExcludedPath,
  isMediaPath,
} from '@workbench/shared/backup/exclude';
import { sha256File } from './backup-files';

const BUSY_RETRIES = 3;
const BUSY_DELAY_MS = 200;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isBusyError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /SQLITE_BUSY|database is locked|database table is locked/i.test(
    message,
  );
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlite(): typeof import('node:sqlite') {
  return process.getBuiltinModule(
    'node:sqlite',
  ) as typeof import('node:sqlite');
}

/**
 * 递归枚举 data/ 下的 .db 文件（POSIX 相对路径）。
 * data-only 排除整个媒体库（含 media.db）；no-videos 保留 media.db。
 */
export async function findDbFiles(
  profileDir: string,
  mediaMode: BackupMediaMode,
): Promise<string[]> {
  const root = path.join(profileDir, 'data');
  const found: string[] = [];
  const dataOnly = mediaMode === 'data-only';
  const skipDir = (rel: string): boolean =>
    isExcludedPath(rel) || (dataOnly && isMediaPath(rel));

  async function visit(dir: string, relDir: string): Promise<void> {
    let items;
    try {
      items = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const rel = relDir ? `${relDir}/${item.name}` : item.name;
      const abs = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        if (skipDir(rel)) continue;
        await visit(abs, rel);
      } else if (
        item.isFile() &&
        isDatabaseFile(rel) &&
        !(dataOnly && isMediaPath(rel))
      ) {
        found.push(rel);
      }
    }
  }

  await visit(root, 'data');
  found.sort();
  return found;
}

/**
 * 用第二连接执行 VACUUM INTO 生成一致性快照，并对产物做 integrity_check。
 * 源库仍可被写连接使用；WAL 模式下读到的是已提交状态。
 */
export async function snapshotDatabase(
  sourceFile: string,
  destFile: string,
  rel: string,
): Promise<{ size: number; sha256: string; integrity: 'ok' }> {
  const { DatabaseSync } = sqlite();
  await fsp.mkdir(path.dirname(destFile), { recursive: true });

  let attempt = 0;
  for (;;) {
    // 每次重试前清掉可能的半截目标，否则 VACUUM INTO 会因文件已存在而失败
    await fsp.rm(destFile, { force: true });
    const db = new DatabaseSync(sourceFile);
    try {
      db.exec(`VACUUM INTO ${sqlString(destFile)}`);
      break;
    } catch (error) {
      if (attempt < BUSY_RETRIES && isBusyError(error)) {
        attempt += 1;
        await delay(BUSY_DELAY_MS * attempt);
        continue;
      }
      throw error;
    } finally {
      db.close();
    }
  }

  const check = new DatabaseSync(destFile);
  try {
    const rows = check.prepare('PRAGMA integrity_check').all() as Array<
      Record<string, unknown>
    >;
    const values = rows.flatMap((row) => Object.values(row));
    if (rows.length !== 1 || values[0] !== 'ok') {
      throw new Error(`数据库快照校验失败：${rel}`);
    }
  } finally {
    check.close();
  }

  const stat = await fsp.stat(destFile);
  return {
    size: stat.size,
    sha256: await sha256File(destFile),
    integrity: 'ok',
  };
}
