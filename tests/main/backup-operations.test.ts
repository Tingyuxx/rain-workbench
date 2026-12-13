import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deleteOperationSnapshot,
  listOperationSnapshots,
  operationsRoot,
  readOperationModules,
  resolveOperationPath,
  restoreOperationSnapshot,
} from '../../apps/desktop/src/main/backup/backup-operations';
import { prepareRestorePlan } from '../../apps/desktop/src/main/backup/backup-restore-prep';
import { planSelectiveRestore } from '../../apps/desktop/src/main/backup/backup-restore-selective';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-ops-'));
  temps.push(dir);
  return dir;
}

async function seed(
  profile: string,
  name: string,
  manifest: unknown,
): Promise<string> {
  const dir = path.join(operationsRoot(profile), name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'manifest.json'),
    JSON.stringify(manifest),
  );
  return dir;
}

function manifest(label: string): Record<string, unknown> {
  return {
    format: 1,
    kind: 'manual',
    createdAt: '2026-12-13T01:00:00.000Z',
    totalBytes: 10,
    media: true,
    mediaMode: 'all',
    files: [{ path: 'data/notes-store/notes/a.md', size: 10 }],
    databases: [],
    operation: {
      trigger: 'notes.delete',
      label,
      modules: ['notes'],
    },
  };
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('backup operations', () => {
  it('lists operation snapshots with summaries', async () => {
    const profile = await tempDir();
    await seed(profile, 'op-20261213-120001-bbbb', manifest('删除笔记 2'));
    await seed(profile, 'op-20261213-120000-aaaa', manifest('删除笔记 1'));

    const list = await listOperationSnapshots(profile);

    expect(list).toHaveLength(2);
    expect(list[0].label).toBe('删除笔记 2');
    expect(list[0].modules).toEqual(['notes']);
    expect(list[0].totalBytes).toBe(10);
  });

  it('reads modules and rejects paths outside the operations dir', async () => {
    const profile = await tempDir();
    const dir = await seed(profile, 'op-20261213-120000-aaaa', manifest('x'));

    expect(await readOperationModules(profile, dir)).toEqual(['notes']);
    expect(resolveOperationPath(profile, dir)).toBe(path.resolve(dir));

    const outside = await tempDir();
    expect(() => resolveOperationPath(profile, outside)).toThrow(
      '路径不在操作快照目录内',
    );
  });

  it('deletes a snapshot inside the operations dir', async () => {
    const profile = await tempDir();
    const dir = await seed(profile, 'op-20261213-120000-aaaa', manifest('x'));

    await deleteOperationSnapshot(profile, dir);

    expect(await listOperationSnapshots(profile)).toHaveLength(0);
    await expect(fs.stat(dir)).rejects.toBeTruthy();
  });

  it('restores operation snapshots selectively, never as a full backup', async () => {
    const profile = await tempDir();
    const opManifest = {
      ...manifest('x'),
      files: [
        { path: 'data/notes-store/notes/a.md', size: 10 },
        { path: 'data/finance-store/other.json', size: 5 },
      ],
    };
    const dir = await seed(profile, 'op-20261213-120000-aaaa', opManifest);

    // 快照自带的 modules 只会生成该模块的选择性恢复计划
    const modules = await readOperationModules(profile, dir);
    const plan = planSelectiveRestore(dir, profile, opManifest, 'test', modules);
    expect(plan.roots).toEqual(['data/notes-store']);
    expect(
      plan.files.every((file) =>
        file.relative.startsWith('data/notes-store/'),
      ),
    ).toBe(true);

    // 即便走通用恢复口且未显式传 modules，也必须按快照模块选择性恢复
    await prepareRestorePlan(profile, dir);
    const marker = JSON.parse(
      await fs.readFile(
        path.join(profile, '.restore-pending.json'),
        'utf8',
      ),
    ) as { modules?: string[] };
    expect(marker.modules).toEqual(['notes']);

    await restoreOperationSnapshot(profile, dir);
    const again = JSON.parse(
      await fs.readFile(
        path.join(profile, '.restore-pending.json'),
        'utf8',
      ),
    ) as { modules?: string[] };
    expect(again.modules).toEqual(['notes']);
  });
});
