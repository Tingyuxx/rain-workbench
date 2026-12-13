import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOperationSnapshot,
  deleteOperationSnapshot,
  listOperationSnapshots,
  operationSnapshotsDir,
} from '../../apps/desktop-host/src/op-snapshot';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-op-'));
  temps.push(dir);
  return dir;
}

async function write(root: string, rel: string, content: string): Promise<void> {
  const target = path.join(root, ...rel.split('/'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

function createDatabase(file: string): void {
  const mod = process.getBuiltinModule(
    'node:sqlite',
  ) as typeof import('node:sqlite');
  const db = new mod.DatabaseSync(file);
  try {
    db.exec('CREATE TABLE t (x INTEGER)');
    db.exec('INSERT INTO t (x) VALUES (1)');
  } finally {
    db.close();
  }
}

async function readManifest(
  snapshotPath: string,
): Promise<Record<string, unknown>> {
  return JSON.parse(
    await fs.readFile(path.join(snapshotPath, 'manifest.json'), 'utf8'),
  ) as Record<string, unknown>;
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('operation snapshot', () => {
  it('snapshots only the requested finance module with a database copy', async () => {
    const profile = await tempDir();
    await write(profile, 'data/notes-store/notes/a.md', 'note');
    const dbFile = path.join(profile, 'data', 'finance-store', 'finance.db');
    await fs.mkdir(path.dirname(dbFile), { recursive: true });
    createDatabase(dbFile);

    const result = await createOperationSnapshot({
      profileDir: profile,
      modules: ['finance'],
      trigger: 'finance.importCsv',
      label: '财务导入',
    });

    const manifest = await readManifest(result.path);
    expect(manifest.files).toEqual([]);
    const databases = manifest.databases as Array<{ path: string }>;
    expect(databases.map((db) => db.path)).toEqual([
      'data/finance-store/finance.db',
    ]);
    expect(result.summary.modules).toEqual(['finance']);
    expect(result.summary.label).toBe('财务导入');
    expect(result.summary.dbCount).toBe(1);
  });

  it('snapshots notes, templates and history for the notes module', async () => {
    const profile = await tempDir();
    await write(profile, 'data/notes-store/notes/a.md', 'note');
    await write(profile, 'data/notes-store/templates/t1.json', '{}');
    await write(profile, 'data/notes-store/history/a/1.md', 'old');
    await write(profile, 'data/finance-store/finance.json', '{}');

    const result = await createOperationSnapshot({
      profileDir: profile,
      modules: ['notes'],
      trigger: 'notes.delete',
      label: '删除笔记',
    });

    const manifest = await readManifest(result.path);
    const paths = (manifest.files as Array<{ path: string }>)
      .map((file) => file.path)
      .sort();
    expect(paths).toEqual([
      'data/notes-store/history/a/1.md',
      'data/notes-store/notes/a.md',
      'data/notes-store/templates/t1.json',
    ]);
    expect(result.summary.modules).toEqual(['notes']);
    expect(result.summary.dbCount).toBe(0);
  });

  it('keeps only the newest snapshots and leaves no temp dirs', async () => {
    const profile = await tempDir();
    await write(profile, 'data/notes-store/notes/a.md', 'note');

    for (let second = 1; second <= 3; second += 1) {
      await createOperationSnapshot({
        profileDir: profile,
        modules: ['notes'],
        trigger: 'notes.delete',
        label: `删除笔记 ${second}`,
        now: new Date(2026, 11, 13, 12, 0, second),
        maxKeep: 2,
      });
    }

    const list = await listOperationSnapshots(profile);
    expect(list).toHaveLength(2);
    expect(list.map((item) => item.label).sort()).toEqual([
      '删除笔记 2',
      '删除笔记 3',
    ]);

    const entries = await fs.readdir(operationSnapshotsDir(profile));
    expect(entries.some((name) => name.startsWith('.tmp-'))).toBe(false);
  });

  it('deletes a snapshot and rejects paths outside the operations dir', async () => {
    const profile = await tempDir();
    await write(profile, 'data/notes-store/notes/a.md', 'note');

    const result = await createOperationSnapshot({
      profileDir: profile,
      modules: ['notes'],
      trigger: 'notes.delete',
      label: '删除笔记',
    });

    await deleteOperationSnapshot(profile, result.path);
    expect(await listOperationSnapshots(profile)).toHaveLength(0);

    const outside = await tempDir();
    await expect(
      deleteOperationSnapshot(profile, outside),
    ).rejects.toThrow('路径不在操作快照目录内');

    const root = operationSnapshotsDir(profile);
    const fake = path.join(root, 'not-a-snapshot');
    await fs.mkdir(fake, { recursive: true });
    await expect(
      deleteOperationSnapshot(profile, fake),
    ).rejects.toThrow('不是有效的操作快照');
  });
});
