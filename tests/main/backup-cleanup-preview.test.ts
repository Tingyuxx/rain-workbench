import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { previewCleanup } from '../../apps/desktop/src/main/backup/backup-cleanup-preview';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 12, 12);
const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'workbench-preview-'));
  temps.push(dir);
  return dir;
}

async function seedBackup(
  targetDir: string,
  name: string,
  kind: 'auto' | 'manual',
  daysAgo: number,
  totalBytes = 1024,
): Promise<string> {
  const dir = path.join(targetDir, name);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      format: 1,
      kind,
      createdAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
      totalBytes,
    }),
  );
  return dir;
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fsp.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('cleanup preview', () => {
  it('keeps everything when the next backup fits the daily window', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-a', 'auto', 1);

    const preview = await previewCleanup(
      target,
      { daily: 3, weekly: 0, monthly: 0 },
      NOW,
    );

    expect(preview.remove).toEqual([]);
    expect(preview.freedBytes).toBe(0);
  });

  it('lists the oldest autos that fall outside the window', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-a', 'auto', 1, 100);
    await seedBackup(target, 'workbench-b', 'auto', 2, 200);
    const old = await seedBackup(target, 'workbench-c', 'auto', 3, 300);
    const older = await seedBackup(target, 'workbench-d', 'auto', 4, 400);

    const preview = await previewCleanup(
      target,
      { daily: 3, weekly: 0, monthly: 0 },
      NOW,
    );

    expect(preview.remove.map((entry) => entry.path).sort()).toEqual(
      [old, older].sort(),
    );
    expect(preview.freedBytes).toBe(700);
  });

  it('ignores manual backups and unreadable manifests', async () => {
    const target = await tempDir();
    await seedBackup(target, 'workbench-a', 'auto', 1);
    await seedBackup(target, 'workbench-manual', 'manual', 2);
    const broken = path.join(target, 'workbench-broken');
    await fsp.mkdir(broken, { recursive: true });

    const preview = await previewCleanup(
      target,
      { daily: 0, weekly: 0, monthly: 0 },
      NOW,
    );

    // 新备份占满唯一保留位，已有 auto 被列出；manual/损坏目录不受影响
    expect(preview.remove).toHaveLength(1);
    expect(preview.remove[0].path.endsWith('workbench-a')).toBe(true);
  });
});
