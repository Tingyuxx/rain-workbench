import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBackup } from '../../apps/desktop-host/src/backup-create';
import {
  runBackupPreview,
  scanBackupPlan,
} from '../../apps/desktop-host/src/backup-plan';

let root: string;
let profileDir: string;
let targetDir: string;

async function writeFile(rel: string, data: string): Promise<void> {
  const file = path.join(profileDir, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-plan-'));
  profileDir = path.join(root, 'profile');
  targetDir = path.join(root, 'backups');
  await fs.mkdir(profileDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('backup scan plan', () => {
  it('classifies new, changed and reused files against the previous backup', async () => {
    await writeFile('data/notes-store/notes/a.md', 'A');
    await writeFile('data/notes-store/notes/b.md', 'BB');
    await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
    });

    await writeFile('data/notes-store/notes/a.md', 'A2');
    const changed = path.join(profileDir, 'data/notes-store/notes/a.md');
    const future = new Date(Date.now() + 1000);
    await fs.utimes(changed, future, future);
    await writeFile('data/notes-store/notes/c.md', 'CCC');

    const plan = await scanBackupPlan(profileDir, targetDir, 'all');

    expect(plan.stats.newFiles).toBe(1);
    expect(plan.stats.changedFiles).toBe(1);
    expect(plan.stats.reusedFiles).toBe(1);
    expect(plan.stats.copyBytes).toBe(
      Buffer.byteLength('A2') + Buffer.byteLength('CCC'),
    );
    expect(plan.stats.reusedBytes).toBe(Buffer.byteLength('BB'));
    expect(plan.stats.bytesTotal).toBe(
      Buffer.byteLength('A2') +
        Buffer.byteLength('BB') +
        Buffer.byteLength('CCC'),
    );
  });

  it('treats missing previous files as changed during preview', async () => {
    await writeFile('data/notes-store/notes/a.md', 'A');
    const first = await createBackup({
      profileDir,
      targetDir,
      kind: 'manual',
      appVersion: '1',
    });
    await fs.rm(path.join(first.path, 'profile/data/notes-store/notes/a.md'));

    const stats = await runBackupPreview(
      { targetDir, mediaMode: 'all' },
      profileDir,
    );

    expect(stats.reusedFiles).toBe(0);
    expect(stats.changedFiles).toBe(1);
    expect(stats.copyBytes).toBe(Buffer.byteLength('A'));
  });

  it('returns the same stats through the preview RPC helper', async () => {
    await writeFile('data/notes-store/notes/a.md', 'A');

    const stats = await runBackupPreview(
      { targetDir, mediaMode: 'all' },
      profileDir,
    );

    expect(stats.newFiles).toBe(1);
    expect(stats.changedFiles).toBe(0);
    expect(stats.reusedFiles).toBe(0);
    expect(stats.filesTotal).toBe(1);
  });
});
