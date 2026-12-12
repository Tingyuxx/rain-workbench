import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cleanupAutoBackups,
  purgeTrash,
  TRASH_DIR,
} from '../../apps/desktop-host/src/backup-cleanup';

const DAY = 24 * 60 * 60 * 1000;
// 本地中午，避免时区导致跨日/跨月判断抖动
const BASE = new Date(2026, 5, 20, 12).getTime();

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'workbench-cleanup-'));
  temps.push(dir);
  return dir;
}

async function seedBackup(
  targetDir: string,
  name: string,
  kind: 'auto' | 'manual',
  createdAt: number,
): Promise<string> {
  const dir = path.join(targetDir, name);
  await fsp.mkdir(path.join(dir, 'profile'), { recursive: true });
  await fsp.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      format: 1,
      kind,
      createdAt: new Date(createdAt).toISOString(),
      totalBytes: 1024,
    }),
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

describe('auto cleanup quarantine', () => {
  it('moves old auto backups into the trash instead of deleting them', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-new', 'auto', BASE);
    const old = await seedBackup(target, 'workbench-old', 'auto', BASE - DAY);

    const result = await cleanupAutoBackups(
      target,
      { daily: 1, weekly: 0, monthly: 0 },
      new Date(BASE),
    );

    expect(result.removed).toEqual([old]);
    expect(await exists(old)).toBe(false);
    const trash = await fsp.readdir(path.join(target, TRASH_DIR));
    expect(trash).toHaveLength(1);
    expect(trash[0].startsWith('workbench-old-')).toBe(true);
  });

  it('always keeps the newest auto backup', async () => {
    const target = await tempDir();
    const newest = await seedBackup(target, 'workbench-new', 'auto', BASE);
    const older = await seedBackup(target, 'workbench-old', 'auto', BASE - DAY);

    const result = await cleanupAutoBackups(
      target,
      { daily: 0, weekly: 0, monthly: 0 },
      new Date(BASE),
    );

    expect(result.removed).toEqual([older]);
    expect(await exists(newest)).toBe(true);
  });

  it('never touches manual backups', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-new', 'auto', BASE);
    const manual = await seedBackup(target, 'workbench-manual', 'manual', BASE);

    const result = await cleanupAutoBackups(
      target,
      { daily: 0, weekly: 0, monthly: 0 },
      new Date(BASE),
    );

    expect(result.removed).toEqual([]);
    expect(await exists(manual)).toBe(true);
  });

  it('purges trash entries only after the grace period', async () => {
    const target = await tempDir();
    const trashDir = path.join(target, TRASH_DIR);
    const old = path.join(trashDir, 'old');
    const fresh = path.join(trashDir, 'fresh');
    await fsp.mkdir(old, { recursive: true });
    await fsp.mkdir(fresh, { recursive: true });
    const oldTime = new Date(BASE - 8 * DAY);
    await fsp.utimes(old, oldTime, oldTime);

    const purged = await purgeTrash(target, new Date(BASE));

    expect(purged).toBe(1);
    expect(await exists(old)).toBe(false);
    expect(await exists(fresh)).toBe(true);
  });

  it('keeps an explicitly protected directory', async () => {
    const target = await tempDir();
    const newest = await seedBackup(target, 'workbench-new', 'auto', BASE);
    const protectedDir = await seedBackup(
      target,
      'workbench-keep',
      'auto',
      BASE - DAY,
    );
    const older = await seedBackup(
      target,
      'workbench-old',
      'auto',
      BASE - 2 * DAY,
    );

    const result = await cleanupAutoBackups(
      target,
      { daily: 0, weekly: 0, monthly: 0 },
      new Date(BASE),
      protectedDir,
    );

    expect(result.removed).toEqual([older]);
    expect(await exists(protectedDir)).toBe(true);
    expect(await exists(newest)).toBe(true);
  });

  it('leaves backups untouched when the trash path cannot be created', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-new', 'auto', BASE);
    const old = await seedBackup(target, 'workbench-old', 'auto', BASE - DAY);
    // 用文件占据隔离区路径，mkdtemp/rename 会失败
    await fsp.writeFile(path.join(target, TRASH_DIR), 'not a directory');

    const result = await cleanupAutoBackups(
      target,
      { daily: 1, weekly: 0, monthly: 0 },
      new Date(BASE),
    );

    expect(result.removed).toEqual([]);
    expect(await exists(old)).toBe(true);
  });
});
