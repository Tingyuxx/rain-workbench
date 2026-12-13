import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  BackupRun,
  BackupSummary,
} from '@workbench/shared/backup/backup';
import { BackupHistoryStore } from '../../apps/desktop/src/main/backup/backup-history';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-hist-'));
  temps.push(dir);
  return dir;
}

function run(overrides: Partial<BackupRun>): BackupRun {
  return {
    kind: 'manual',
    startedAt: '2026-12-13T01:00:00.000Z',
    finishedAt: '2026-12-13T01:01:00.000Z',
    ok: true,
    durationMs: 1000,
    totalBytes: 100,
    ...overrides,
  };
}

function summary(overrides: Partial<BackupSummary>): BackupSummary {
  return {
    path: 'D:/backups/workbench-a',
    kind: 'auto',
    createdAt: '2026-12-12T01:00:00.000Z',
    totalBytes: 50,
    fileCount: 1,
    dbCount: 0,
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('BackupHistoryStore', () => {
  it('persists runs, verifies and drills', async () => {
    const profile = await tempDir();
    const store = new BackupHistoryStore(profile);

    await store.recordRun(run({ ok: true, totalBytes: 100, linkedBytes: 40 }));
    await store.recordRun(
      run({ ok: false, startedAt: '2026-12-13T02:00:00.000Z' }),
    );
    await store.recordRun(
      run({
        ok: false,
        cancelled: true,
        startedAt: '2026-12-13T03:00:00.000Z',
      }),
    );
    await store.recordVerify({ at: '2026-12-13T04:00:00.000Z', ok: true });
    await store.recordDrill({
      at: '2026-12-13T05:00:00.000Z',
      ok: true,
      files: 3,
      bytes: 300,
    });

    const loaded = await new BackupHistoryStore(profile).load();
    expect(loaded.totals).toEqual({
      success: 1,
      failure: 1,
      cancelled: 1,
    });
    const day = loaded.days.find((item) => item.date === '2026-12-13');
    expect(day).toMatchObject({ success: 1, failure: 1, bytes: 100 });
    expect(loaded.verifies).toHaveLength(1);
    expect(loaded.drills).toHaveLength(1);
  });

  it('seeds history once from existing backups and failed runs', async () => {
    const profile = await tempDir();
    const store = new BackupHistoryStore(profile);
    const backups = [
      summary({ createdAt: '2026-12-11T01:00:00.000Z', totalBytes: 50 }),
      summary({ createdAt: '2026-12-12T01:00:00.000Z', totalBytes: 80 }),
    ];
    const runs = [
      run({ ok: false, startedAt: '2026-12-13T01:00:00.000Z' }),
      run({ ok: true, startedAt: '2026-12-12T01:00:00.000Z' }),
    ];

    const seeded = await store.loadOrSeed(backups, runs);
    expect(seeded.totals.success).toBe(2);
    expect(seeded.totals.failure).toBe(1);

    // 已有 history.json 时不再重复回填
    const again = await store.loadOrSeed(backups, runs);
    expect(again.totals.success).toBe(2);
    expect(again.totals.failure).toBe(1);
  });
});
