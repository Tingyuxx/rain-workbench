import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { afterEach, describe, expect, it } from 'vitest';
import yazl from 'yazl';
import {
  BackupPackageCancelledError,
  exportBackupPackage,
  importBackupPackage,
  safeEntryPath,
} from '../../apps/desktop/src/main/backup/backup-package';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-pkg-'));
  temps.push(dir);
  return dir;
}

function sha(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function write(root: string, rel: string, content: string): Promise<void> {
  const target = path.join(root, ...rel.split('/'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

async function makeBackup(root: string): Promise<string> {
  const backupDir = path.join(root, 'workbench-20261213-120000-aaaa');
  const content = 'hello';
  await write(
    backupDir,
    'profile/data/notes-store/notes/a.md',
    content,
  );
  await write(
    backupDir,
    'manifest.json',
    JSON.stringify({
      format: 1,
      kind: 'manual',
      createdAt: '2026-12-13T04:00:00.000Z',
      totalBytes: Buffer.byteLength(content),
      files: [
        {
          path: 'data/notes-store/notes/a.md',
          size: Buffer.byteLength(content),
          sha256: sha(content),
        },
      ],
      databases: [],
    }),
  );
  return backupDir;
}

async function craftZip(
  file: string,
  entries: Array<{ name: string; data: Buffer | string }>,
): Promise<void> {
  const zip = new yazl.ZipFile();
  for (const entry of entries) {
    zip.addBuffer(Buffer.from(entry.data), entry.name);
  }
  zip.end();
  await pipeline(zip.outputStream, fsSync.createWriteStream(file));
}

async function importDirs(targetDir: string): Promise<string[]> {
  return (await fs.readdir(targetDir).catch(() => [])).filter((name) =>
    name.startsWith('.workbench-tmp-import-'),
  );
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('backup package', () => {
  it('exports a backup and imports it back into the history layout', async () => {
    const root = await tempDir();
    const backupDir = await makeBackup(root);
    const zipPath = path.join(root, 'pkg.zip');

    const exported = await exportBackupPackage(backupDir, zipPath);
    expect(exported.files).toBeGreaterThan(0);
    expect((await fs.stat(zipPath)).size).toBeGreaterThan(0);

    const target = await tempDir();
    const { dir } = await importBackupPackage(zipPath, target);

    expect(path.basename(dir)).toMatch(/^workbench-/);
    expect(
      await fs.readFile(
        path.join(dir, 'profile', 'data', 'notes-store', 'notes', 'a.md'),
        'utf8',
      ),
    ).toBe('hello');
    expect(JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'))).toMatchObject(
      { format: 1 },
    );
    expect(await importDirs(target)).toHaveLength(0);
  });

  it('rejects path traversal entries and leaves nothing behind', async () => {
    const root = await tempDir();
    const zipPath = path.join(root, 'evil.zip');
    // yazl 会拒绝非法文件名，这里先生成等长的安全名，再按字节改写成 `../`
    await craftZip(zipPath, [{ name: 'xx/evil.txt', data: 'x' }]);
    const bytes = await fs.readFile(zipPath);
    const patched = Buffer.from(bytes);
    const from = Buffer.from('xx/evil.txt');
    const to = Buffer.from('../evil.txt');
    let index = patched.indexOf(from);
    while (index !== -1) {
      to.copy(patched, index);
      index = patched.indexOf(from, index + to.length);
    }
    await fs.writeFile(zipPath, patched);

    const outer = await tempDir();
    const target = path.join(outer, 'target');
    await fs.mkdir(target, { recursive: true });
    await expect(importBackupPackage(zipPath, target)).rejects.toBeTruthy();
    expect(await importDirs(target)).toHaveLength(0);
    await expect(
      fs.stat(path.join(outer, 'evil.txt')),
    ).rejects.toBeTruthy();
  });

  it('rejects packages without a manifest or with mismatched sizes', async () => {
    const root = await tempDir();

    const noManifest = path.join(root, 'nomanifest.zip');
    await craftZip(noManifest, [{ name: 'profile/x.txt', data: 'x' }]);
    await expect(importBackupPackage(noManifest, await tempDir())).rejects.toThrow(
      '缺少 manifest.json',
    );

    const mismatch = path.join(root, 'mismatch.zip');
    await craftZip(mismatch, [
      {
        name: 'manifest.json',
        data: JSON.stringify({
          format: 1,
          createdAt: '2026-12-13T04:00:00.000Z',
          files: [{ path: 'data/x.txt', size: 999, sha256: 'x' }],
          databases: [],
        }),
      },
      { name: 'profile/data/x.txt', data: 'x' },
    ]);
    await expect(importBackupPackage(mismatch, await tempDir())).rejects.toThrow(
      '大小不符',
    );
  });

  it('sanitises entry paths', () => {
    expect(safeEntryPath('data/notes-store/a.md')).toEqual({
      relative: 'data/notes-store/a.md',
      isDirectory: false,
    });
    expect(safeEntryPath('img/').isDirectory).toBe(true);
    for (const bad of ['../evil', 'a/../b', '/abs', 'C:\\x', 'a//b', './x']) {
      expect(() => safeEntryPath(bad)).toThrow();
    }
  });

  it('cancels export and import without leaving partial output', async () => {
    const root = await tempDir();
    const backupDir = await makeBackup(root);
    const zipPath = path.join(root, 'cancelled.zip');

    await expect(
      exportBackupPackage(backupDir, zipPath, { isCancelled: () => true }),
    ).rejects.toBeInstanceOf(BackupPackageCancelledError);
    await expect(fs.stat(zipPath)).rejects.toBeTruthy();
    await expect(fs.stat(`${zipPath}.tmp`)).rejects.toBeTruthy();

    const good = path.join(root, 'good.zip');
    await exportBackupPackage(backupDir, good);
    const target = await tempDir();
    await expect(
      importBackupPackage(good, target, { isCancelled: () => true }),
    ).rejects.toBeInstanceOf(BackupPackageCancelledError);
    expect(await importDirs(target)).toHaveLength(0);
  });

  it('cancels part-way through export and import and cleans up', async () => {
    const root = await tempDir();
    const backupDir = await makeBackup(root);
    await write(backupDir, 'profile/data/notes-store/notes/b.md', 'bb');

    const midZip = path.join(root, 'mid.zip');
    let exportCalls = 0;
    await expect(
      exportBackupPackage(backupDir, midZip, {
        isCancelled: () => {
          exportCalls += 1;
          return exportCalls >= 3;
        },
      }),
    ).rejects.toBeInstanceOf(BackupPackageCancelledError);
    await expect(fs.stat(midZip)).rejects.toBeTruthy();
    await expect(fs.stat(`${midZip}.tmp`)).rejects.toBeTruthy();

    const good = path.join(root, 'good-mid.zip');
    await exportBackupPackage(backupDir, good);
    const target = await tempDir();
    let importCalls = 0;
    await expect(
      importBackupPackage(good, target, {
        isCancelled: () => {
          importCalls += 1;
          return importCalls >= 3;
        },
      }),
    ).rejects.toBeInstanceOf(BackupPackageCancelledError);
    expect(await importDirs(target)).toHaveLength(0);
  });

  it('rejects incompatible format and bad database sizes', async () => {
    const root = await tempDir();

    const badFormat = path.join(root, 'format.zip');
    await craftZip(badFormat, [
      {
        name: 'manifest.json',
        data: JSON.stringify({
          format: 2,
          createdAt: '2026-12-13T04:00:00.000Z',
          files: [],
          databases: [],
        }),
      },
    ]);
    await expect(importBackupPackage(badFormat, await tempDir())).rejects.toThrow(
      '不兼容',
    );

    const badDb = path.join(root, 'db.zip');
    await craftZip(badDb, [
      {
        name: 'manifest.json',
        data: JSON.stringify({
          format: 1,
          createdAt: '2026-12-13T04:00:00.000Z',
          files: [],
          databases: [{ path: 'data/finance.db', size: 9, sha256: 'x' }],
        }),
      },
      { name: 'db/data/finance.db', data: 'x' },
    ]);
    await expect(importBackupPackage(badDb, await tempDir())).rejects.toThrow(
      '大小不符',
    );
  });
});
