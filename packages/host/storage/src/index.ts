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
// 与共享数据目录保留名冲突，禁止作为插件 id
const RESERVED_PLUGIN_IDS = new Set(['_shared']);

export function assertPluginId(pluginId: string): void {
  // Windows 文件系统不区分大小写、忽略结尾的点与空格，按归一化后的名字校验
  const normalized = pluginId.replace(/[. ]+$/g, '').toLowerCase();
  if (
    !pluginIdPattern.test(pluginId) ||
    !normalized ||
    normalized !== pluginId.toLowerCase() ||
    RESERVED_PLUGIN_IDS.has(normalized)
  ) {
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

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface SharedEntry {
  key: string;
  value: JsonValue;
  updated: string;
}

/** host 暴露给插件的内核服务名 */
export const SHARED_STORAGE_SERVICE = 'workbench.storage';

const SHARED_MAX_BYTES = 1024 * 1024;
const namespacePattern = /^[A-Za-z0-9._-]{1,64}$/;

interface SharedRow {
  key: string;
  value: string;
  updated: string;
}

function assertJsonValue(value: unknown, depth = 0): void {
  if (depth > 64) throw new Error('值嵌套过深或包含循环引用');
  if (value === null) return;

  const type = typeof value;
  if (type === 'string' || type === 'boolean') return;
  if (type === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new Error('值包含非有限数字');
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertJsonValue(item, depth + 1);
    return;
  }
  if (type === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new Error('值不是合法 JSON');
    }
    for (const item of Object.values(value as Record<string, unknown>)) {
      assertJsonValue(item, depth + 1);
    }
    return;
  }
  throw new Error('值不是合法 JSON');
}

/**
 * 跨插件共享的小型键值存储（SQLite），按 namespace 隔离。
 * 大文件与文档仍放在各插件 dataDir，不要塞进这里。
 */
export class SharedStore {
  private readonly db: SqliteDatabase;
  private closed = false;

  constructor(dbPath: string) {
    this.db = openDatabase(dbPath, [
      (db) => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS shared_kv (
            namespace TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            updated TEXT NOT NULL,
            PRIMARY KEY (namespace, key)
          );
        `);
      },
    ]);
  }

  private validateNamespace(namespace: string): void {
    if (!namespacePattern.test(namespace)) {
      throw new Error(`非法命名空间：${namespace}`);
    }
  }

  private validateKey(key: string): void {
    if (!key || key.length > 256) {
      throw new Error('非法键名');
    }
  }

  get(namespace: string, key: string): JsonValue | undefined {
    this.validateNamespace(namespace);
    this.validateKey(key);
    const row = this.db
      .prepare('SELECT value FROM shared_kv WHERE namespace = ? AND key = ?')
      .get(namespace, key) as { value?: string } | undefined;
    if (!row || typeof row.value !== 'string') return undefined;
    try {
      return JSON.parse(row.value) as JsonValue;
    } catch {
      console.warn(`[storage] 忽略损坏的键值 ${namespace}/${key}`);
      return undefined;
    }
  }

  set(namespace: string, key: string, value: JsonValue): void {
    this.validateNamespace(namespace);
    this.validateKey(key);

    assertJsonValue(value);
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new Error('值无法序列化为 JSON');
    }
    if (Buffer.byteLength(serialized, 'utf8') > SHARED_MAX_BYTES) {
      throw new Error('值过大（上限 1MB）');
    }

    this.db
      .prepare(
        `INSERT INTO shared_kv (namespace, key, value, updated)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(namespace, key)
         DO UPDATE SET value = excluded.value, updated = excluded.updated`,
      )
      .run(namespace, key, serialized, new Date().toISOString());
  }

  delete(namespace: string, key: string): boolean {
    this.validateNamespace(namespace);
    this.validateKey(key);
    const result = this.db
      .prepare('DELETE FROM shared_kv WHERE namespace = ? AND key = ?')
      .run(namespace, key) as { changes?: number | bigint };
    return Number(result.changes ?? 0) > 0;
  }

  list(namespace: string, prefix = ''): SharedEntry[] {
    this.validateNamespace(namespace);
    const rows = this.db
      .prepare(
        'SELECT key, value, updated FROM shared_kv WHERE namespace = ? ORDER BY key',
      )
      .all(namespace) as unknown as SharedRow[];

    const entries: SharedEntry[] = [];
    for (const row of rows) {
      if (prefix && !row.key.startsWith(prefix)) continue;
      try {
        entries.push({
          key: row.key,
          value: JSON.parse(row.value) as JsonValue,
          updated: row.updated,
        });
      } catch {
        console.warn(`[storage] 忽略损坏的键值 ${namespace}/${row.key}`);
      }
    }
    return entries;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
