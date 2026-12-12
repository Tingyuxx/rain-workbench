import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { selectAutoKeep } from '@workbench/shared/backup/retention';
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

function entries(count: number): Array<{ dir: string; createdAt: number }> {
  return Array.from({ length: count }, (_, index) => ({
    dir: `d${index}`,
    createdAt: BASE - index * DAY,
  }));
}

describe('GFS auto retention', () => {
  it('keeps the newest N daily backups', () => {
    const keep = selectAutoKeep(entries(20), {
      daily: 3,
      weekly: 0,
      monthly: 0,
    });
    expect([...keep].sort()).toEqual(['d0', 'd1', 'd2']);
  });

  it('keeps one representative per recent week and month', () => {
    // BASE=6/20 周六（周一 6/15）；d6=6/14 周日属上一周（周一 6/08），是那周最新
    const week = selectAutoKeep(entries(30), {
      daily: 0,
      weekly: 2,
      monthly: 0,
    });
    expect([...week].sort()).toEqual(['d0', 'd6']);

    // BASE=6/20 本地：d0 属 6 月，d20=5/31 属 5 月
    const month = selectAutoKeep(entries(40), {
      daily: 0,
      weekly: 0,
      monthly: 2,
    });
    expect([...month].sort()).toEqual(['d0', 'd20']);
  });

  it('disables a tier when its count is zero', () => {
    expect(
      selectAutoKeep(entries(10), { daily: 0, weekly: 0, monthly: 0 }).size,
    ).toBe(0);
    expect(
      selectAutoKeep(entries(10), { daily: 0, weekly: 2, monthly: 0 }).size,
    ).toBe(2);
  });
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
});
