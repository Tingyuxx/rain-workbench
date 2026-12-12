import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runBackupDelete } from '../../apps/desktop-host/src/backup-delete';
import { TRASH_DIR } from '../../apps/desktop-host/src/backup-cleanup';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'workbench-delete-'));
  temps.push(dir);
  return dir;
}

async function seedBackup(targetDir: string, name: string): Promise<string> {
  const dir = path.join(targetDir, name);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ format: 1, kind: 'manual', createdAt: '2026-12-12' }),
  );
  return dir;
}

async function exists(target: string): Promise<boolean> {
  return fsp
    .access(target)
    .then(() => true)
    .catch(() => false);
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fsp.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('backup delete', () => {
  it('moves a backup into the trash', async () => {
    const target = await tempDir();
    const backup = await seedBackup(target, 'workbench-20261212-120000');
    const keep = await seedBackup(target, 'workbench-20261211-120000');

    await runBackupDelete({ targetDir: target, path: backup });

    expect(await exists(backup)).toBe(false);
    expect(await exists(keep)).toBe(true);
    const trash = await fsp.readdir(path.join(target, TRASH_DIR));
    expect(trash).toHaveLength(1);
    expect(trash[0].startsWith('workbench-20261212-120000-')).toBe(true);
  });

  it('rejects paths outside the backup root or not backup directories', async () => {
    const target = await tempDir();
    const outside = await tempDir();
    const backup = await seedBackup(target, 'workbench-20261212-120000');
    const nested = path.join(backup, 'profile');
    await fsp.mkdir(nested, { recursive: true });

    await expect(
      runBackupDelete({ targetDir: target, path: path.join(outside, 'x') }),
    ).rejects.toThrow(/有效的备份目录/);
    await expect(
      runBackupDelete({ targetDir: target, path: nested }),
    ).rejects.toThrow(/有效的备份目录/);
    await expect(
      runBackupDelete({ targetDir: target, path: path.join(target, 'other') }),
    ).rejects.toThrow(/有效的备份目录/);
    expect(await exists(backup)).toBe(true);
  });
});
