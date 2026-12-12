import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readProfile,
  readUserPatchResult,
  togglePlugin,
  writeProfile,
} from '../../apps/desktop-host/src/profile-store';

const tempDirs: string[] = [];

function makeProfileDir(payload: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
  tempDirs.push(dir);
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify(payload),
    'utf8',
  );
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('readProfile legacy bundle ids', () => {
  it('keeps media enabled when the old profile enabled media-poc', () => {
    const dir = makeProfileDir({
      workbench: { profile: { bundles: ['notes', 'media-poc'] } },
    });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes', 'media'],
      seen: ['notes', 'media'],
    });
  });

  it('auto-enables bundles the old profile never listed', () => {
    const dir = makeProfileDir({
      workbench: { profile: { bundles: ['notes'] } },
    });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes', 'media'],
      seen: ['notes', 'media'],
    });
  });

  it('does not revive a bundle disabled after it was seen', () => {
    const dir = makeProfileDir({
      workbench: {
        profile: { bundles: ['notes'], seen: ['notes', 'media'] },
      },
    });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes'],
      seen: ['notes', 'media'],
    });
  });

  it('auto-enables bundles missing from a written legacy profile', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);

    await writeProfile(dir, { bundles: ['notes'] });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes', 'media'],
      seen: ['notes', 'media'],
    });
  });

  it('falls back to all bundles when the profile file is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes', 'media'],
      seen: ['notes', 'media'],
    });
  });

  it('拒绝覆盖损坏的用户 patch', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);
    const patchPath = path.join(dir, 'workbench.patch.yml');
    fs.writeFileSync(patchPath, 'not: [valid', 'utf8');

    expect(readUserPatchResult(dir).corrupted).toBe(true);
    await expect(togglePlugin(dir, 'notes-store', false)).rejects.toThrow(
      '损坏',
    );
    expect(fs.readFileSync(patchPath, 'utf8')).toBe('not: [valid');
  });

  it('串行化并发开关，避免后写覆盖先写', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);

    await Promise.all([
      togglePlugin(dir, 'notes-store', false),
      togglePlugin(dir, 'media-store', false),
    ]);

    const entries = readUserPatchResult(dir).entries;
    expect(entries).toHaveLength(2);
  });
});
