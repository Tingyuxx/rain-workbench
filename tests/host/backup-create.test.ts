import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '@workbench/storage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createBackup,
  isInside,
  type BackupManifest,
} from '../../apps/desktop-host/src/backup-create';

let root: string;
let profileDir: string;
let targetDir: string;
let openDbs: Array<{ close: () => void }> = [];

async function writeFile(rel: string, data: string): Promise<void> {
  const file = path.join(profileDir, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}

function makeLiveDb(rel: string, value: string) {
  const file = path.join(profileDir, rel);
  const db = openDatabase(file, [
    (d) => d.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)'),
  ]);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(`INSERT INTO t (v) VALUES ('${value}')`);
  openDbs.push(db);
  return db;
}

async function readManifest(dir: string): Promise<BackupManifest> {
  return JSON.parse(
    await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'),
  ) as BackupManifest;
}

async function listBackups(): Promise<string[]> {
  const items = await fs.readdir(targetDir, { withFileTypes: true });
  return items
    .filter((item) => item.isDirectory() && item.name.startsWith('workbench-'))
    .map((item) => item.name)
    .sort();
}

async function seedBackup(
  name: string,
  kind: 'auto' | 'manual',
  createdAt: string,
): Promise<void> {
  const dir = path.join(targetDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ format: 1, kind, createdAt }),
  );
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-backup-'));
  profileDir = path.join(root, 'profile');
  targetDir = path.join(root, 'backups');
  openDbs = [];
  await fs.mkdir(profileDir, { recursive: true });
});

afterEach(async () => {
  for (const db of openDbs) {
    try {
      db.close();
    } catch {
      // ignore
    }
  }
  await fs.rm(root, { recursive: true, force: true });
});

describe('backup create', () => {
  it('copies user files, snapshots live databases and records a manifest', async () => {
    await writeFile('package.json', '{"name":"profile"}');
    await writeFile('workbench.patch.yml', 'entries: []\n');
    await writeFile('data/notes-store/notes/a.md', '# 你好');
    // 应排除
    await writeFile('data/media-store/media/.uploads/partial.bin', 'x');
    await writeFile('data/media-store/media/.reconciled-at', '2026');
    await writeFile('data/update/cache/pkg.zip', 'x');
    await writeFile('data/backup/settings.json', '{}');
    await writeFile('ai/key.bin', 'secret');
    await writeFile('data/notes-store/.note.abc.tmp', 'x');
    makeLiveDb('data/finance-store/finance.db', 'f1');
    makeLiveDb('data/media-store/media/media.db', 'm1');

    const result = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '9.9.9',
    });

    expect(result.kind).toBe('manual');
    expect(result.dbCount).toBe(2);
    expect(result.fileCount).toBe(3);
    expect(result.totalBytes).toBeGreaterThan(0);

    const backup = result.path;
    const manifest = await readManifest(backup);
    expect(manifest.format).toBe(1);
    expect(manifest.appVersion).toBe('9.9.9');
    expect(manifest.databases.map((db) => db.path)).toEqual([
      'data/finance-store/finance.db',
      'data/media-store/media/media.db',
    ]);
    for (const db of manifest.databases) {
      expect(db.integrity).toBe('ok');
      expect(db.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(manifest.files.map((file) => file.path).sort()).toEqual([
      'data/notes-store/notes/a.md',
      'package.json',
      'workbench.patch.yml',
    ]);

    // 文件副本
    expect(
      await fs.readFile(path.join(backup, 'profile/package.json'), 'utf8'),
    ).toBe('{"name":"profile"}');
    // 排除项不出现
    for (const rel of [
      'profile/data/media-store/media/.uploads/partial.bin',
      'profile/data/media-store/media/.reconciled-at',
      'profile/data/update/cache/pkg.zip',
      'profile/data/backup/settings.json',
      'profile/ai/key.bin',
      'profile/data/notes-store/.note.abc.tmp',
      'profile/data/finance-store/finance.db',
    ]) {
      await expect(fs.access(path.join(backup, rel))).rejects.toThrow();
    }

    // 快照内容一致且可读（直接打开，避免迁移逻辑）
    const sqlite = process.getBuiltinModule(
      'node:sqlite',
    ) as typeof import('node:sqlite');
    const snapshot = new sqlite.DatabaseSync(
      path.join(backup, 'db/data/finance-store/finance.db'),
    );
    try {
      const row = snapshot.prepare('SELECT v FROM t').get() as { v: string };
      expect(row.v).toBe('f1');
      const check = snapshot.prepare('PRAGMA integrity_check').get() as {
        integrity_check: string;
      };
      expect(check.integrity_check).toBe('ok');
    } finally {
      snapshot.close();
    }
    await expect(
      fs.access(path.join(backup, 'db/data/media-store/media/media.db')),
    ).resolves.toBeUndefined();
  });

  it('rejects a target directory inside the profile', async () => {
    await writeFile('package.json', '{}');
    await expect(
      createBackup({
        profileDir,
        targetDir: path.join(profileDir, 'backups'),
        kind: 'manual',
        appVersion: '1',
      }),
    ).rejects.toThrow(/profile/);
  });

  it('keeps only the newest 7 auto backups', async () => {
    await writeFile('package.json', '{}');
    await fs.mkdir(targetDir, { recursive: true });
    for (let i = 0; i < 8; i += 1) {
      await seedBackup(
        `workbench-seed-${i}`,
        'auto',
        `2026-01-0${i + 1}T00:00:00.000Z`,
      );
    }

    await createBackup({
      profileDir,
      targetDir,
      kind: 'auto',
      appVersion: '1',
    });

    const names = await listBackups();
    expect(names).toHaveLength(7);
    // 最旧的两个被删除
    expect(names).not.toContain('workbench-seed-0');
    expect(names).not.toContain('workbench-seed-1');
  });

  it('never deletes manual backups', async () => {
    await writeFile('package.json', '{}');
    await fs.mkdir(targetDir, { recursive: true });
    for (let i = 0; i < 8; i += 1) {
      await seedBackup(
        `workbench-auto-${i}`,
        'auto',
        `2026-01-0${i + 1}T00:00:00.000Z`,
      );
    }
    await seedBackup('workbench-manual-a', 'manual', '2025-12-01T00:00:00.000Z');
    await seedBackup('workbench-manual-b', 'manual', '2025-12-02T00:00:00.000Z');

    await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
    });

    const names = await listBackups();
    expect(names).toContain('workbench-manual-a');
    expect(names).toContain('workbench-manual-b');
    // auto 仍被裁到 7 份
    const autos = names.filter((name) => name.includes('auto'));
    expect(autos).toHaveLength(7);
  });

  it('detects nesting with isInside', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
    expect(isInside('/a/b', '/a/b')).toBe(true);
    expect(isInside('/a/b', '/a/c')).toBe(false);
  });
});
