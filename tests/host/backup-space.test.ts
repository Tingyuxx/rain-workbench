import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ensureSpace,
  SPACE_MARGIN_BYTES,
} from '../../apps/desktop-host/src/backup-space';
import { TRASH_DIR } from '../../apps/desktop-host/src/backup-cleanup';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'workbench-space-'));
  temps.push(dir);
  return dir;
}

async function seedBackup(
  targetDir: string,
  name: string,
  kind: 'auto' | 'manual',
  createdAt: string,
): Promise<string> {
  const dir = path.join(targetDir, name);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify({ format: 1, kind, createdAt, totalBytes: 1 }),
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

describe('space eviction', () => {
  it('skips when the filesystem probe is unavailable', async () => {
    const target = await tempDir();
    const auto = await seedBackup(target, 'workbench-a', 'auto', '2026-01-01');

    const result = await ensureSpace(target, 1, { probe: async () => null });

    expect(result).toEqual({ evicted: [], purgedTrash: false });
    expect(await exists(auto)).toBe(true);
  });

  it('purges the trash before touching backups', async () => {
    const target = await tempDir();
    const auto = await seedBackup(target, 'workbench-a', 'auto', '2026-01-01');
    await fsp.mkdir(path.join(target, TRASH_DIR, 'old'), { recursive: true });
    let calls = 0;

    const result = await ensureSpace(target, 1, {
      probe: async () => {
        calls += 1;
        return calls === 1 ? 1 : SPACE_MARGIN_BYTES * 2;
      },
    });

    expect(result).toEqual({ evicted: [], purgedTrash: true });
    expect(await exists(path.join(target, TRASH_DIR))).toBe(false);
    expect(await exists(auto)).toBe(true);
  });

  it('evicts oldest autos first and keeps the newest and manual backups', async () => {
    const target = await tempDir();
    const oldest = await seedBackup(
      target,
      'workbench-oldest',
      'auto',
      '2026-01-01',
    );
    const middle = await seedBackup(
      target,
      'workbench-middle',
      'auto',
      '2026-01-02',
    );
    const newest = await seedBackup(
      target,
      'workbench-newest',
      'auto',
      '2026-01-03',
    );
    const manual = await seedBackup(
      target,
      'workbench-manual',
      'manual',
      '2026-01-04',
    );
    let calls = 0;

    const result = await ensureSpace(target, 1, {
      probe: async () => {
        calls += 1;
        return calls <= 2 ? 1 : SPACE_MARGIN_BYTES * 2;
      },
    });

    expect(result.evicted).toEqual([oldest]);
    expect(await exists(oldest)).toBe(false);
    expect(await exists(middle)).toBe(true);
    expect(await exists(newest)).toBe(true);
    expect(await exists(manual)).toBe(true);
  });

  it('never evicts explicitly protected directories', async () => {
    const target = await tempDir();
    const oldest = await seedBackup(target, 'workbench-oldest', 'auto', '2026-01-01');
    const protectedDir = await seedBackup(
      target,
      'workbench-protected',
      'auto',
      '2026-01-02',
    );
    const newest = await seedBackup(target, 'workbench-newest', 'auto', '2026-01-03');
    let calls = 0;

    const result = await ensureSpace(target, 1, {
      probe: async () => {
        calls += 1;
        return calls <= 2 ? 1 : SPACE_MARGIN_BYTES * 2;
      },
      protectDirs: [protectedDir],
    });

    expect(result.evicted).toEqual([oldest]);
    expect(await exists(oldest)).toBe(false);
    expect(await exists(protectedDir)).toBe(true);
    expect(await exists(newest)).toBe(true);
  });

  it('throws without evicting protected directories', async () => {
    const target = await tempDir();
    const protectedDir = await seedBackup(
      target,
      'workbench-protected',
      'auto',
      '2026-01-01',
    );
    const newest = await seedBackup(target, 'workbench-newest', 'auto', '2026-01-02');

    await expect(
      ensureSpace(target, 1, {
        probe: async () => 1,
        protectDirs: [protectedDir],
      }),
    ).rejects.toThrow(/磁盘空间不足/);
    expect(await exists(protectedDir)).toBe(true);
    expect(await exists(newest)).toBe(true);
  });

  it('throws after evicting everything it may delete', async () => {
    const target = await tempDir();
    const oldest = await seedBackup(target, 'workbench-old', 'auto', '2026-01-01');
    const newest = await seedBackup(target, 'workbench-new', 'auto', '2026-01-02');
    const manual = await seedBackup(
      target,
      'workbench-manual',
      'manual',
      '2026-01-03',
    );

    await expect(ensureSpace(target, 1, { probe: async () => 1 })).rejects.toThrow(
      /磁盘空间不足.*已清理 1 份最旧自动备份仍不足/,
    );

    expect(await exists(oldest)).toBe(false);
    expect(await exists(newest)).toBe(true);
    expect(await exists(manual)).toBe(true);
  });
});
