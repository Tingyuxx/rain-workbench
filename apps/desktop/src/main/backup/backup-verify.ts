import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { planRestore, stampForRestore, type RestoreEntry } from './backup-restore';

export interface BackupVerifyResult {
  ok: boolean;
  files: number;
  databases: number;
  error?: string;
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

async function verifyEntry(entry: RestoreEntry): Promise<void> {
  const stat = await fsp.stat(entry.source).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw new Error(`备份文件缺失：${entry.relative}`);
  }
  if (stat.size !== entry.size) {
    throw new Error(`备份文件大小不符：${entry.relative}`);
  }
  if (!entry.sha256) {
    throw new Error(`备份清单缺少校验值：${entry.relative}`);
  }
  if ((await sha256File(entry.source)) !== entry.sha256) {
    throw new Error(`备份文件校验失败：${entry.relative}`);
  }
}

/** 只读打开备份数据库做 integrity_check；运行环境不支持时视为跳过。 */
export function sqliteIntegrity(file: string): boolean {
  let mod;
  try {
    mod = process.getBuiltinModule(
      'node:sqlite',
    ) as typeof import('node:sqlite');
  } catch {
    return true;
  }
  if (!mod?.DatabaseSync) return true;
  let db: InstanceType<typeof mod.DatabaseSync> | undefined;
  try {
    db = new mod.DatabaseSync(file, { readOnly: true });
    const rows = db.prepare('PRAGMA integrity_check').all() as Array<
      Record<string, unknown>
    >;
    const values = rows.flatMap((row) => Object.values(row));
    return rows.length === 1 && values[0] === 'ok';
  } catch {
    return false;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

/**
 * 只读校验备份：解析清单、路径安全校验、逐文件 SHA-256、数据库 integrity。
 * 不修改任何文件；路径与恢复共用同一套校验。
 */
export async function verifyBackup(
  backupDir: string,
  profileDir: string,
): Promise<BackupVerifyResult> {
  let files = 0;
  let databases = 0;
  try {
    const resolved = path.resolve(backupDir);
    const raw = await fsp.readFile(
      path.join(resolved, 'manifest.json'),
      'utf8',
    );
    const plan = planRestore(
      resolved,
      profileDir,
      JSON.parse(raw),
      stampForRestore(),
    );
    for (const entry of plan.files) {
      await verifyEntry(entry);
      files += 1;
    }
    for (const entry of plan.databases) {
      await verifyEntry(entry);
      if (!sqliteIntegrity(entry.source)) {
        throw new Error(`数据库完整性校验失败：${entry.relative}`);
      }
      databases += 1;
    }
    return { ok: true, files, databases };
  } catch (error) {
    return {
      ok: false,
      files,
      databases,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
