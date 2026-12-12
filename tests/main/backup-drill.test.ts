import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '@workbench/storage';
import { afterEach, describe, expect, it } from 'vitest';
import { runRestoreDrill } from '../../apps/desktop/src/main/backup/backup-drill';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-drill-test-'));
  temps.push(dir);
  return dir;
}

async function sha256(file: string): Promise<string> {
  return crypto
    .createHash('sha256')
    .update(await fs.readFile(file))
    .digest('hex');
}

interface SeedOptions {
  files?: Record<string, string>;
  withDatabase?: boolean;
}

async function seedBackup(
  root: string,
  options: SeedOptions = {},
): Promise<string> {
  const backupDir = path.join(root, 'workbench-20261212-120000');
  const files = options.files ?? { 'data/a.txt': 'hello' };
  const manifestFiles = [];
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(backupDir, 'profile', ...relative.split('/'));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
    manifestFiles.push({
      path: relative,
      size: Buffer.byteLength(content),
      sha256: await sha256(file),
    });
  }

  const databases = [];
  if (options.withDatabase !== false) {
    const dbFile = path.join(backupDir, 'db', 'data', 'test.db');
    await fs.mkdir(path.dirname(dbFile), { recursive: true });
    const db = openDatabase(dbFile, [
      (handle) => handle.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)'),
    ]);
    db.exec("INSERT INTO t (v) VALUES ('x')");
    db.close();
    const stat = await fs.stat(dbFile);
    databases.push({
      path: 'data/test.db',
      size: stat.size,
      sha256: await sha256(dbFile),
      integrity: 'ok',
    });
  }

  await fs.writeFile(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify({
      format: 1,
      kind: 'manual',
      createdAt: new Date().toISOString(),
      media: true,
      mediaMode: 'all',
      totalBytes: 0,
      files: manifestFiles,
      databases,
    }),
  );
  return backupDir;
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('restore drill', () => {
  it('copies sampled files and databases and validates them', async () => {
    const root = await tempDir();
    const tempRoot = await tempDir();
    const backupDir = await seedBackup(root);

    const result = await runRestoreDrill({ backupDir, tempRoot });

    expect(result.ok).toBe(true);
    expect(result.files).toBe(1);
    expect(result.databases).toBe(1);
    expect(result.bytes).toBeGreaterThan(0);
    expect(await fs.readdir(tempRoot)).toEqual([]);
  });

  it('fails when a sampled file no longer matches the manifest', async () => {
    const root = await tempDir();
    const tempRoot = await tempDir();
    const backupDir = await seedBackup(root);
    await fs.writeFile(path.join(backupDir, 'profile/data/a.txt'), 'tampered');

    const result = await runRestoreDrill({ backupDir, tempRoot });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/文件校验失败/);
  });

  it('fails when the copied database fails integrity_check', async () => {
    const root = await tempDir();
    const tempRoot = await tempDir();
    const backupDir = await seedBackup(root, { withDatabase: false });
    const dbFile = path.join(backupDir, 'db/data/broken.db');
    await fs.mkdir(path.dirname(dbFile), { recursive: true });
    await fs.writeFile(dbFile, 'not a sqlite database');
    const manifestPath = path.join(backupDir, 'manifest.json');
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    manifest.databases = [
      {
        path: 'data/broken.db',
        size: (await fs.stat(dbFile)).size,
        sha256: await sha256(dbFile),
        integrity: 'ok',
      },
    ];
    await fs.writeFile(manifestPath, JSON.stringify(manifest));

    const result = await runRestoreDrill({ backupDir, tempRoot });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/完整性失败/);
  });

  it('samples at most the configured number of files', async () => {
    const root = await tempDir();
    const tempRoot = await tempDir();
    const files: Record<string, string> = {};
    for (let index = 0; index < 30; index += 1) {
      files[`data/f${index}.txt`] = `content-${index}`;
    }
    const backupDir = await seedBackup(root, { files, withDatabase: false });

    const result = await runRestoreDrill({
      backupDir,
      tempRoot,
      maxFiles: 5,
    });

    expect(result.ok).toBe(true);
    expect(result.files).toBe(5);
  });

  it('respects the sample byte budget', async () => {
    const root = await tempDir();
    const tempRoot = await tempDir();
    const files = {
      'data/a.txt': '0123456789',
      'data/b.txt': '0123456789',
    };
    const backupDir = await seedBackup(root, { files, withDatabase: false });

    const result = await runRestoreDrill({
      backupDir,
      tempRoot,
      maxBytes: 15,
    });

    expect(result.ok).toBe(true);
    expect(result.files).toBe(1);
  });
});
