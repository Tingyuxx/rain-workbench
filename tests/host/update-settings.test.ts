import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UpdateSettingsStore } from '../../apps/desktop/src/main/update/update-settings';
import { DEFAULT_UPDATE_PREFERENCES } from '@workbench/shared/update/update';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-update-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('update settings store', () => {
  it('returns defaults when the file is missing', async () => {
    const store = new UpdateSettingsStore(path.join(dir, 'update'));
    expect(await store.load()).toEqual(DEFAULT_UPDATE_PREFERENCES);
  });

  it('round-trips preferences and ignores invalid fields', async () => {
    const store = new UpdateSettingsStore(path.join(dir, 'update'));
    const preferences = {
      ...DEFAULT_UPDATE_PREFERENCES,
      autoDownload: true,
      skippedVersion: 'v2026.12.11.1',
      lastCheckedAt: '2026-12-11T08:00:00.000Z',
    };
    await store.save(preferences);
    expect(await store.load()).toEqual(preferences);

    const file = path.join(dir, 'update', 'settings.json');
    await fs.writeFile(
      file,
      JSON.stringify({ autoCheck: 'yes', skippedVersion: 42 }),
      'utf8',
    );
    expect(await store.load()).toMatchObject({
      autoCheck: true,
      skippedVersion: null,
    });
  });
});
