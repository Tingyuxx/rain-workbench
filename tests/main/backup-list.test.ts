import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listBackupSummaries } from '../../apps/desktop/src/main/backup/backup-list';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-list-'));
  temps.push(dir);
  return dir;
}

async function seed(
  targetDir: string,
  name: string,
  manifest: unknown,
): Promise<void> {
  const dir = path.join(targetDir, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify(manifest),
  );
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('backup list', () => {
  it('lists unsupported formats with compatible=false', async () => {
    const target = await tempDir();
    await seed(target, 'workbench-current', {
      format: 1,
      kind: 'auto',
      createdAt: '2026-12-12T10:00:00.000Z',
      totalBytes: 100,
      files: [{}],
      databases: [],
      appVersion: '2026.12.12-1',
    });
    await seed(target, 'workbench-legacy', {
      format: 2,
      kind: 'manual',
      createdAt: '2026-12-11T10:00:00.000Z',
      totalBytes: 200,
    });
    const broken = path.join(target, 'workbench-broken');
    await fs.mkdir(broken, { recursive: true });
    await fs.writeFile(path.join(broken, 'manifest.json'), 'not json');

    const list = await listBackupSummaries(target);

    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      kind: 'auto',
      compatible: true,
      format: 1,
      fileCount: 1,
      appVersion: '2026.12.12-1',
    });
    expect(list[1]).toMatchObject({
      kind: 'manual',
      compatible: false,
      format: 2,
    });
  });
});
