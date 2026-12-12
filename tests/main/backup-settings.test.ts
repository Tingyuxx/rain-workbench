import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackupSettingsStore } from '../../apps/desktop/src/main/backup/backup-settings';

let root: string;
let store: BackupSettingsStore;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-settings-'));
  store = new BackupSettingsStore(root, 'C:/default-backups');
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('backup settings store', () => {
  it('merges concurrent status mutations instead of overwriting', async () => {
    await Promise.all([
      store.mutateStatus((current) => ({ ...current, lastError: 'boom' })),
      store.mutateStatus((current) => ({ ...current, lastVerifyOk: true })),
      store.mutateStatus((current) => ({
        ...current,
        lastStaleNoticeDate: '2026-12-12',
      })),
    ]);

    const status = await store.loadStatus();
    expect(status.lastError).toBe('boom');
    expect(status.lastVerifyOk).toBe(true);
    expect(status.lastStaleNoticeDate).toBe('2026-12-12');
  });

  it('merges concurrent settings mutations instead of overwriting', async () => {
    await Promise.all([
      store.mutateSettings((current) => ({ ...current, enabled: false })),
      store.mutateSettings((current) => ({ ...current, retainDaily: 3 })),
      store.mutateSettings((current) => ({ ...current, lastAutoDate: '2026-12-12' })),
    ]);

    const settings = await store.loadSettings();
    expect(settings.enabled).toBe(false);
    expect(settings.retainDaily).toBe(3);
    expect(settings.lastAutoDate).toBe('2026-12-12');
  });
});
