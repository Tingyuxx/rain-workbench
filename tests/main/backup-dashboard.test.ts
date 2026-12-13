import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import {
  BackupService,
  type BackupServiceOptions,
} from '../../apps/desktop/src/main/backup/backup-service';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-dash-'));
  temps.push(dir);
  return dir;
}

function makeService(profileDir: string, targetDir: string): BackupService {
  const callHostStream: BackupServiceOptions['callHostStream'] = () => ({
    promise: Promise.resolve({ result: null } as RpcResponse),
    cancel: () => {},
  });
  return new BackupService({
    profileDir,
    appVersion: 'test',
    defaultTargetDir: targetDir,
    callHostStream,
  });
}

async function seedBackup(
  targetDir: string,
  name: string,
  manifest: Record<string, unknown>,
): Promise<void> {
  const dir = path.join(targetDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify(manifest),
  );
}

function manifest(totalBytes: number): Record<string, unknown> {
  return {
    format: 1,
    kind: 'auto',
    createdAt: '2026-12-13T04:00:00.000Z',
    totalBytes,
    appVersion: 'test',
    media: true,
    mediaMode: 'all',
    files: [],
    databases: [],
  };
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('BackupService dashboard', () => {
  it('seeds history only once even when called concurrently', async () => {
    const profile = await tempDir();
    const target = await tempDir();
    await seedBackup(target, 'workbench-20261213-040000-aaaa', manifest(123));

    const service = makeService(profile, target);
    const [first, second] = await Promise.all([
      service.dashboard(),
      service.dashboard(),
    ]);
    const third = await service.dashboard();

    expect(first.totals.success).toBe(1);
    expect(second.totals.success).toBe(1);
    expect(third.totals.success).toBe(1);
    expect(third.days).toHaveLength(1);
    expect(third.days[0].bytes).toBe(123);
    expect(third.targetDir).toBe(path.resolve(target));
    expect(
      third.freeBytes === null || typeof third.freeBytes === 'number',
    ).toBe(true);
  });

  it('rebuilds a corrupt history file from existing backups', async () => {
    const profile = await tempDir();
    const target = await tempDir();
    await seedBackup(target, 'workbench-20261213-050000-bbbb', manifest(50));
    const historyFile = path.join(profile, 'data', 'backup', 'history.json');
    await fs.mkdir(path.dirname(historyFile), { recursive: true });
    await fs.writeFile(historyFile, 'not-json');

    const dashboard = await makeService(profile, target).dashboard();

    expect(dashboard.totals.success).toBe(1);
    expect(dashboard.days[0].bytes).toBe(50);
  });
});
