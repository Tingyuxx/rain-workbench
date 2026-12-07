import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  atomicWriteFile,
  JsonStore,
  openDatabase,
  pluginDataDir,
  resolveWithin,
  type SqliteDatabase,
} from '@workbench/storage';

let root: string;
const sqlite = process.getBuiltinModule(
  'node:sqlite',
) as typeof import('node:sqlite');

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-storage-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('resolveWithin', () => {
  it('resolves paths inside the root', () => {
    expect(resolveWithin(root, 'a/b.md')).toBe(
      path.resolve(root, 'a/b.md'),
    );
  });

  it('rejects traversal, absolute, empty and root-relative paths', () => {
    expect(resolveWithin(root, '../evil')).toBeNull();
    expect(resolveWithin(root, 'a/../../evil')).toBeNull();
    expect(resolveWithin(root, '')).toBeNull();
    expect(resolveWithin(root, '.')).toBeNull();
    expect(resolveWithin(root, path.resolve(root, 'abs.md'))).toBeNull();
    expect(resolveWithin(root, 'a\0b')).toBeNull();
    if (process.platform === 'win32') {
      expect(resolveWithin(root, '..\\evil')).toBeNull();
    }
  });

  it('allows names that merely start with dots', () => {
    expect(resolveWithin(root, '..foo')).toBe(path.resolve(root, '..foo'));
    expect(resolveWithin(root, '..evil/a.md')).toBe(
      path.resolve(root, '..evil/a.md'),
    );
    expect(resolveWithin(root, 'a/../b.md')).toBe(
      path.resolve(root, 'b.md'),
    );
  });
});

describe('pluginDataDir', () => {
  it('joins a safe plugin id under data/', () => {
    expect(pluginDataDir(root, 'demo')).toBe(path.join(root, 'data', 'demo'));
  });

  it('rejects unsafe plugin ids', () => {
    expect(() => pluginDataDir(root, '../evil')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, 'a/b')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, '.')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, '_shared')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, '_SHARED')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, 'demo.')).toThrow('非法插件 id');
    expect(() => pluginDataDir(root, 'demo ')).toThrow('非法插件 id');
  });
});

describe('atomicWriteFile', () => {
  it('creates directories, writes and replaces without temp files', async () => {
    const file = path.join(root, 'nested', 'a.txt');
    await atomicWriteFile(file, 'hello');
    expect(await fs.readFile(file, 'utf8')).toBe('hello');

    await atomicWriteFile(file, Buffer.from('bye'));
    expect(await fs.readFile(file, 'utf8')).toBe('bye');

    const entries = await fs.readdir(path.dirname(file));
    expect(entries.some((name) => name.endsWith('.tmp'))).toBe(false);
  });
});

describe('openDatabase migrations', () => {
  it('runs pending migrations once in order', () => {
    const file = path.join(root, 'db', 'test.db');
    const runs: number[] = [];
    const migrations = [
      (db: SqliteDatabase) => {
        runs.push(1);
        db.exec('CREATE TABLE t (x INTEGER)');
      },
      (db: SqliteDatabase) => {
        runs.push(2);
        db.exec('ALTER TABLE t ADD COLUMN y INTEGER');
      },
    ];

    openDatabase(file, migrations).close();
    openDatabase(file, migrations).close();

    expect(runs).toEqual([1, 2]);
  });

  it('rolls back and keeps the last committed version on failure', () => {
    const file = path.join(root, 'db', 'fail.db');
    const good = (db: SqliteDatabase) => db.exec('CREATE TABLE t (x INTEGER)');
    const bad = (): void => {
      throw new Error('boom');
    };

    expect(() => openDatabase(file, [good, bad])).toThrow('boom');

    const raw = new sqlite.DatabaseSync(file);
    try {
      expect(raw.prepare('PRAGMA user_version').get()).toEqual({
        user_version: 1,
      });
    } finally {
      raw.close();
    }
  });

  it('refuses to open a database newer than known migrations', () => {
    const file = path.join(root, 'db', 'future.db');
    openDatabase(file, [(db) => db.exec('CREATE TABLE t (x INTEGER)')]).close();

    const raw = new sqlite.DatabaseSync(file);
    raw.exec('PRAGMA user_version = 5');
    raw.close();

    expect(() =>
      openDatabase(file, [(db) => db.exec('CREATE TABLE t2 (x INTEGER)')]),
    ).toThrow('高于已知迁移数');
  });
});

describe('JsonStore', () => {
  const validate = (value: unknown): Record<string, unknown> | undefined =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;

  it('reports missing, valid and corrupted files', async () => {
    const file = path.join(root, 'config.json');
    const store = new JsonStore(file, validate);

    expect(store.readSync()).toEqual({ missing: true });

    await store.write({ a: 1 });
    expect(store.readSync()).toEqual({ value: { a: 1 } });

    await fs.writeFile(file, '{ bad', 'utf8');
    const corrupted = store.readSync();
    expect(corrupted.value).toBeUndefined();
    expect(corrupted.error).toBeInstanceOf(Error);
  });
});
