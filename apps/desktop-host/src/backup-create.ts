import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { atomicWriteFile } from '@workbench/storage';
import { EXCLUDED_PATTERNS, isDatabaseFile, isExcludedPath, toPosix } from './backup-exclude';
import { copyTree, sha256File, type BackedUpFile } from './backup-files';

export interface BackupCreateInput {
  profileDir: string;
  targetDir: string;
  kind: 'auto' | 'manual';
  appVersion: string;
}

export interface BackupManifest {
  format: 1;
  kind: 'auto' | 'manual';
  appVersion: string;
  createdAt: string;
  totalBytes: number;
  databases: Array<{
    path: string;
    size: number;
    sha256: string;
    integrity: 'ok';
  }>;
  files: BackedUpFile[];
  excluded: string[];
}

export interface BackupResult {
  path: string;
  kind: 'auto' | 'manual';
  createdAt: string;
  totalBytes: number;
  fileCount: number;
  dbCount: number;
  removed: string[];
}

const KEEP_AUTO_BACKUPS = 7;
const BUSY_RETRIES = 3;
const BUSY_DELAY_MS = 200;

// 宿主内互斥：同一时刻只允许一个备份流程（含清理）。
let inFlight = false;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function timestamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

/** child 是否等于 parent 或位于 parent 之内。 */
export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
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

/** 递归枚举 data/ 下的 .db 文件（POSIX 相对路径）。 */
async function findDbFiles(profileDir: string): Promise<string[]> {
  const root = path.join(profileDir, 'data');
  const found: string[] = [];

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
        if (isExcludedPath(rel)) continue;
        await visit(abs, rel);
      } else if (item.isFile() && isDatabaseFile(rel)) {
        found.push(rel);
      }
    }
  }

  await visit(root, 'data');
  found.sort();
  return found;
}

function sqlite(): typeof import('node:sqlite') {
  return process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
}

/**
 * 用第二连接执行 VACUUM INTO 生成一致性快照，并对产物做 integrity_check。
 * 源库仍可被写连接使用；WAL 模式下读到的是已提交状态。
 */
async function snapshotDatabase(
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

/** 删除 targetDir 下残留的进行中临时目录。 */
async function cleanupStaleTemp(targetDir: string): Promise<void> {
  let items;
  try {
    items = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const item of items) {
    if (item.isDirectory() && item.name.startsWith('.workbench-tmp-')) {
      await fsp.rm(path.join(targetDir, item.name), {
        recursive: true,
        force: true,
      });
    }
  }
}

/** 只在 kind=auto 的旧备份中按时间保留最近 N 份；manual 永不删除。 */
async function cleanupAutoBackups(targetDir: string): Promise<string[]> {
  const items = await fsp.readdir(targetDir, { withFileTypes: true });
  const autos: Array<{ dir: string; createdAt: number }> = [];

  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    const dir = path.join(targetDir, item.name);
    try {
      const raw = await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8');
      const manifest = JSON.parse(raw) as Partial<BackupManifest>;
      if (manifest.format === 1 && manifest.kind === 'auto') {
        autos.push({
          dir,
          createdAt: new Date(manifest.createdAt ?? 0).getTime(),
        });
      }
    } catch {
      // 无 manifest 或损坏的目录不参与自动保留清理，避免误删
    }
  }

  autos.sort((a, b) => b.createdAt - a.createdAt);
  const removed: string[] = [];
  for (const entry of autos.slice(KEEP_AUTO_BACKUPS)) {
    await fsp.rm(entry.dir, { recursive: true, force: true });
    removed.push(entry.dir);
  }
  return removed;
}

async function uniqueDir(targetDir: string, base: string): Promise<string> {
  let candidate = path.join(targetDir, base);
  let suffix = 1;
  for (;;) {
    try {
      await fsp.access(candidate);
      suffix += 1;
      candidate = path.join(targetDir, `${base}-${suffix}`);
    } catch {
      return candidate;
    }
  }
}

export function isBackingUp(): boolean {
  return inFlight;
}

const backupCreateSchema = z.object({
  targetDir: z.string().min(1),
  kind: z.enum(['auto', 'manual']),
  appVersion: z.string().min(1),
});

/** 供宿主路由表绑定：校验参数并注入受控的 profileDir。 */
export function backupCreateRoute(profileDir: string) {
  return (params: unknown) => {
    const input = backupCreateSchema.parse(params ?? {});
    return createBackup({ ...input, profileDir });
  };
}

/**
 * 执行一次备份：临时目录 → 先复制文件 → 再 VACUUM INTO 快照 →
 * 写 manifest → 原子 rename → 清理 auto 旧备份。
 */
export async function createBackup(
  input: BackupCreateInput,
): Promise<BackupResult> {
  if (inFlight) throw new Error('已有备份正在进行，请稍后再试');
  inFlight = true;
  try {
    const profileDir = path.resolve(input.profileDir);
    const targetDir = path.resolve(input.targetDir);
    if (isInside(profileDir, targetDir)) {
      throw new Error('备份目录不能位于 profile 内部');
    }
    await fsp.mkdir(targetDir, { recursive: true });
    await cleanupStaleTemp(targetDir);

    const now = new Date();
    const stamp = timestamp(now);
    const tmpRoot = path.join(targetDir, `.workbench-tmp-${stamp}`);
    const profileTmp = path.join(tmpRoot, 'profile');
    const dbTmp = path.join(tmpRoot, 'db');
    await fsp.mkdir(profileTmp, { recursive: true });
    await fsp.mkdir(dbTmp, { recursive: true });

    try {
      // 1) 先复制文件
      const files = await copyTree(profileDir, profileTmp, isExcludedPath);

      // 2) 再对每个数据库做一致性快照
      const dbFiles = await findDbFiles(profileDir);
      const databases: BackupManifest['databases'] = [];
      for (const rel of dbFiles) {
        const snapshot = await snapshotDatabase(
          path.join(profileDir, rel),
          path.join(dbTmp, rel),
          toPosix(rel),
        );
        databases.push({ path: toPosix(rel), ...snapshot });
      }

      const totalBytes =
        files.reduce((sum, file) => sum + file.size, 0) +
        databases.reduce((sum, db) => sum + db.size, 0);

      const manifest: BackupManifest = {
        format: 1,
        kind: input.kind,
        appVersion: input.appVersion,
        createdAt: now.toISOString(),
        totalBytes,
        databases,
        files,
        excluded: EXCLUDED_PATTERNS,
      };
      // 3) manifest 最后写入
      await atomicWriteFile(
        path.join(tmpRoot, 'manifest.json'),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );

      // 4) 原子 rename 到最终目录
      const finalDir = await uniqueDir(targetDir, `workbench-${stamp}`);
      await fsp.rename(tmpRoot, finalDir);

      // 5) 清理 auto 旧备份（manual 不动）
      const removed = await cleanupAutoBackups(targetDir);

      return {
        path: finalDir,
        kind: input.kind,
        createdAt: manifest.createdAt,
        totalBytes,
        fileCount: files.length,
        dbCount: databases.length,
        removed,
      };
    } catch (error) {
      await fsp.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  } finally {
    inFlight = false;
  }
}
