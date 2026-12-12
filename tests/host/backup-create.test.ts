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
    const paths = manifest.files.map((file) => file.path);
    // 并发复制仍需保持清单顺序
    expect(paths).toEqual([...paths].sort());
    expect(paths).toEqual([
      'data/notes-store/notes/a.md',
      'package.json',
      'workbench.patch.yml',
    ]);
    expect(manifest.copiedFiles + manifest.linkedFiles).toBe(
      manifest.files.length,
    );
    expect(manifest.durationMs).toBeGreaterThanOrEqual(0);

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
      retainDaily: 7,
      retainWeekly: 0,
      retainMonthly: 0,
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
      retainDaily: 7,
      retainWeekly: 0,
      retainMonthly: 0,
    });

    const names = await listBackups();
    expect(names).toContain('workbench-manual-a');
    expect(names).toContain('workbench-manual-b');
    // auto 仍被裁到 7 份
    const autos = names.filter((name) => name.includes('auto'));
    expect(autos).toHaveLength(7);
  });

  it('excludes media folder and media.db in data-only mode', async () => {
    await writeFile('package.json', '{}');
    await writeFile('data/media-store/media/images/a.png', 'IMG');
    await writeFile('data/notes-store/notes/a.md', '#a');
    makeLiveDb('data/media-store/media/media.db', 'm');

    const result = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
      mediaMode: 'data-only',
    });

    expect(result.dbCount).toBe(0);
    const manifest = await readManifest(result.path);
    expect(manifest.media).toBe(false);
    await expect(
      fs.access(
        path.join(result.path, 'profile/data/media-store/media/images/a.png'),
      ),
    ).rejects.toThrow();
    await expect(
      fs.access(path.join(result.path, 'db/data/media-store/media/media.db')),
    ).rejects.toThrow();
    await expect(
      fs.access(path.join(result.path, 'profile/data/notes-store/notes/a.md')),
    ).resolves.toBeUndefined();
  });

  it('keeps thumbnails and media.db but skips video originals', async () => {
    await writeFile('package.json', '{}');
    await writeFile('data/media-store/media/videos/clip.mp4', 'VIDEO');
    await writeFile('data/media-store/media/thumbs/videos/clip.jpg', 'THUMB');
    await writeFile('data/notes-store/notes/a.md', '#a');
    makeLiveDb('data/media-store/media/media.db', 'm');

    const result = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
      mediaMode: 'no-videos',
    });

    expect(result.dbCount).toBe(1);
    await expect(
      fs.access(
        path.join(result.path, 'profile/data/media-store/media/videos/clip.mp4'),
      ),
    ).rejects.toThrow();
    await expect(
      fs.access(
        path.join(
          result.path,
          'profile/data/media-store/media/thumbs/videos/clip.jpg',
        ),
      ),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(result.path, 'db/data/media-store/media/media.db')),
    ).resolves.toBeUndefined();
  });

  it('honours a custom auto retention count', async () => {
    await writeFile('package.json', '{}');
    await fs.mkdir(targetDir, { recursive: true });
    for (let i = 0; i < 3; i += 1) {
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
      retainDaily: 2,
      retainWeekly: 0,
      retainMonthly: 0,
    });

    expect(await listBackups()).toHaveLength(2);
  });

  it('reuses unchanged files via hard links on the second backup', async () => {
    await writeFile('data/notes-store/notes/keep.md', 'SAME');
    await writeFile('data/notes-store/notes/change.md', 'OLD');

    const first = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
    });
    await writeFile('data/notes-store/notes/change.md', 'NEW-CHANGED');
    const second = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
    });

    const keepA = path.join(
      first.path,
      'profile/data/notes-store/notes/keep.md',
    );
    const keepB = path.join(
      second.path,
      'profile/data/notes-store/notes/keep.md',
    );
    const changeA = path.join(
      first.path,
      'profile/data/notes-store/notes/change.md',
    );
    const changeB = path.join(
      second.path,
      'profile/data/notes-store/notes/change.md',
    );

    // 未变文件共享同一 inode（bigint 比较避免精度丢失）
    const a = await fs.stat(keepA, { bigint: true });
    const b = await fs.stat(keepB, { bigint: true });
    expect(a.dev).toBe(b.dev);
    expect(a.ino).toBe(b.ino);

    // 变化文件是独立副本
    const c = await fs.stat(changeA, { bigint: true });
    const d = await fs.stat(changeB, { bigint: true });
    expect(c.ino === d.ino && c.dev === d.dev).toBe(false);

    const manifest = await readManifest(second.path);
    expect(manifest.linkDest).toBe(path.basename(first.path));
    expect(await fs.readFile(keepB, 'utf8')).toBe('SAME');
    expect(await fs.readFile(changeB, 'utf8')).toBe('NEW-CHANGED');
  });

  it('does not reuse hard links across media modes', async () => {
    await writeFile('data/notes-store/notes/a.md', 'A');
    await writeFile('data/media-store/media/videos/clip.mp4', 'V');

    const first = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
      mediaMode: 'all',
    });
    const second = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
      mediaMode: 'no-videos',
    });

    expect((await readManifest(second.path)).linkDest).toBeUndefined();
    const a = await fs.stat(
      path.join(first.path, 'profile/data/notes-store/notes/a.md'),
      { bigint: true },
    );
    const b = await fs.stat(
      path.join(second.path, 'profile/data/notes-store/notes/a.md'),
      { bigint: true },
    );
    expect(a.ino === b.ino && a.dev === b.dev).toBe(false);
  });

  it('aborts on cancel and cleans the temp directory', async () => {
    await writeFile('data/a.txt', 'A');
    await expect(
      createBackup(
        { profileDir, targetDir, kind: 'manual', appVersion: '1' },
        { isCancelled: () => true },
      ),
    ).rejects.toThrow(/取消/);
    expect(await listBackups()).toHaveLength(0);
    const items = await fs.readdir(targetDir).catch(() => [] as string[]);
    expect(items.some((name) => name.startsWith('.workbench-tmp-'))).toBe(
      false,
    );
  });

  it('reports per-module progress that reconciles with the totals', async () => {
    await writeFile('package.json', '{"name":"profile"}');
    await writeFile('data/notes-store/notes/a.md', '# 你好');
    await writeFile('data/media-store/media/pic.jpg', 'image');
    makeLiveDb('data/finance-store/finance.db', 'f1');

    type ModuleSnapshot = {
      id: string;
      filesDone: number;
      filesTotal: number;
      bytesDone: number;
      bytesTotal: number;
    };
    const run = async (): Promise<{
      events: Array<{
        phase: string;
        filesDone: number;
        filesTotal: number;
        bytesDone: number;
        bytesTotal: number;
        modules?: ModuleSnapshot[];
      }>;
    }> => {
      const events: Array<{
        phase: string;
        filesDone: number;
        filesTotal: number;
        bytesDone: number;
        bytesTotal: number;
        modules?: ModuleSnapshot[];
      }> = [];
      await createBackup(
        { profileDir, targetDir, kind: 'manual', appVersion: '1' },
        { onProgress: (progress) => events.push(progress) },
      );
      return { events };
    };

    const { events } = await run();
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].phase).toBe('scan');
    expect(events.some((event) => event.phase === 'finalize')).toBe(true);
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].filesDone).toBeGreaterThanOrEqual(
        events[i - 1].filesDone,
      );
    }

    const scan = events[0];
    expect(scan.modules?.map((module) => module.id)).toEqual([
      'notes',
      'media',
      'finance',
      'other',
    ]);
    expect(scan.filesTotal).toBe(4); // 3 个普通文件 + 1 个数据库

    const final = events[events.length - 1];
    expect(final.filesDone).toBe(4);
    expect(final.modules).toEqual([
      {
        id: 'notes',
        filesDone: 1,
        filesTotal: 1,
        bytesDone: Buffer.byteLength('# 你好'),
        bytesTotal: Buffer.byteLength('# 你好'),
      },
      {
        id: 'media',
        filesDone: 1,
        filesTotal: 1,
        bytesDone: Buffer.byteLength('image'),
        bytesTotal: Buffer.byteLength('image'),
      },
      {
        id: 'finance',
        filesDone: 1,
        filesTotal: 1,
        bytesDone: expect.any(Number),
        bytesTotal: expect.any(Number),
      },
      {
        id: 'other',
        filesDone: 1,
        filesTotal: 1,
        bytesDone: Buffer.byteLength('{"name":"profile"}'),
        bytesTotal: Buffer.byteLength('{"name":"profile"}'),
      },
    ]);
    const finance = final.modules?.find((module) => module.id === 'finance');
    expect(finance?.bytesDone).toBe(finance?.bytesTotal);
    expect(final.bytesDone).toBe(final.bytesTotal);

    // 第二次备份走硬链接复用，模块完成数仍应到齐
    const { events: second } = await run();
    const secondFinal = second[second.length - 1];
    expect(secondFinal.filesDone).toBe(secondFinal.filesTotal);
    expect(secondFinal.bytesDone).toBe(secondFinal.bytesTotal);
    expect(
      secondFinal.modules?.find((module) => module.id === 'notes'),
    ).toMatchObject({ filesDone: 1, filesTotal: 1 });
  });

  it('evicts the oldest auto backup when space is short and retries', async () => {
    await writeFile('data/a.txt', 'A');
    await seedBackup('workbench-old', 'auto', '2026-01-01T00:00:00.000Z');
    await seedBackup('workbench-mid', 'auto', '2026-01-02T00:00:00.000Z');
    let calls = 0;

    const result = await createBackup(
      { profileDir, targetDir, kind: 'manual', appVersion: '1' },
      {
        spaceProbe: async () => {
          calls += 1;
          // 初始与清隔离区后都空间不足；第一次淘汰后充足
          return calls <= 2 ? 1 : Number.MAX_SAFE_INTEGER;
        },
      },
    );

    expect(result.evicted).toEqual([path.join(targetDir, 'workbench-old')]);
    expect(await fs.access(path.join(targetDir, 'workbench-old')).then(
      () => true,
      () => false,
    )).toBe(false);
    expect(await fs.access(path.join(targetDir, 'workbench-mid')).then(
      () => true,
      () => false,
    )).toBe(true);
  });

  it('detects nesting with isInside', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
    expect(isInside('/a/b', '/a/b')).toBe(true);
    expect(isInside('/a/b', '/a/c')).toBe(false);
  });
});
