import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

// 通过运行时内置模块加载，避免打包器把 node:sqlite 改写成第三方 sqlite
const sqlite = process.getBuiltinModule(
  'node:sqlite',
) as typeof import('node:sqlite');
export type SqliteDatabase = InstanceType<typeof sqlite.DatabaseSync>;

const pluginIdPattern = /^[A-Za-z0-9._-]+$/;

export function assertPluginId(pluginId: string): void {
  if (!pluginIdPattern.test(pluginId) || pluginId === '.' || pluginId === '..') {
    throw new Error(`非法插件 id：${pluginId}`);
  }
}

export function pluginDataDir(profileDir: string, pluginId: string): string {
  assertPluginId(pluginId);
  return path.join(profileDir, 'data', pluginId);
}

/**
 * 把相对路径解析到 root 之内，拒绝空值、绝对路径与 `..` 穿越。
 */
export function resolveWithin(root: string, relative: string): string | null {
  if (!relative || relative.includes('\0') || path.isAbsolute(relative)) {
    return null;
  }
  const resolvedRoot = path.resolve(root);
  const file = path.resolve(resolvedRoot, relative);
  const diff = path.relative(resolvedRoot, file);
  if (
    !diff ||
    diff === '..' ||
    diff.startsWith(`..${path.sep}`) ||
    path.isAbsolute(diff)
  ) {
    return null;
  }
  return file;
}

/**
 * 原子写入：先写同目录临时文件并 fsync，再 rename 覆盖目标。
 */
export async function atomicWriteFile(
  file: string,
  data: string | Uint8Array,
): Promise<void> {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temp, 'w');
    try {
      await handle.writeFile(data);
      // 落盘后再替换，降低掉电/崩溃时产生半截文件的风险
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, file);
  } catch (error) {
    // 任何阶段失败都清理临时文件，避免累积 .tmp
    await fs.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

export type Migration = (db: SqliteDatabase) => void;

/**
 * 打开 SQLite 并按 PRAGMA user_version 顺序执行未完成的迁移。
 * 每个迁移在独立事务中执行，失败回滚并关闭数据库。
 */
export function openDatabase(
  file: string,
  migrations: Migration[] = [],
): SqliteDatabase {
  fsSync.mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite.DatabaseSync(file);
  try {
    const row = db.prepare('PRAGMA user_version').get() as
      | { user_version?: number }
      | undefined;
    const current =
      row && typeof row.user_version === 'number' ? row.user_version : 0;
    if (current > migrations.length) {
      throw new Error(
        `数据库版本 ${current} 高于已知迁移数 ${migrations.length}`,
      );
    }

    for (let version = current; version < migrations.length; version += 1) {
      db.exec('BEGIN');
      try {
        migrations[version](db);
        db.exec(`PRAGMA user_version = ${version + 1}`);
        db.exec('COMMIT');
      } catch (error) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // 回滚失败时保留原始错误
        }
        throw error;
      }
    }

    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export interface JsonStoreReadResult<T> {
  value?: T;
  missing?: boolean;
  error?: unknown;
}

/**
 * 小型 JSON 文件存储：同步读取、校验后返回；写入走原子替换。
 */
export class JsonStore<T> {
  constructor(
    private readonly file: string,
    private readonly validate: (value: unknown) => T | undefined,
  ) {}

  readSync(): JsonStoreReadResult<T> {
    let raw: string;
    try {
      raw = fsSync.readFileSync(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return { missing: true };
      }
      return { error };
    }

    try {
      const value = this.validate(JSON.parse(raw));
      return value === undefined
        ? { error: new Error('文件格式无效') }
        : { value };
    } catch (error) {
      return { error };
    }
  }

  async write(value: T): Promise<void> {
    await atomicWriteFile(this.file, `${JSON.stringify(value, null, 2)}\n`);
  }
}
