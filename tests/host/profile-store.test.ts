import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readProfile,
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
    });
  });

  it('keeps media disabled when the old profile never enabled it', () => {
    const dir = makeProfileDir({
      workbench: { profile: { bundles: ['notes'] } },
    });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({ bundles: ['notes'] });
  });

  it('writes a profile that reads back with the same selection', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);

    await writeProfile(dir, { bundles: ['notes'] });

    expect(readProfile(dir, ['notes', 'media'])).toEqual({ bundles: ['notes'] });
  });

  it('falls back to all bundles when the profile file is missing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-profile-'));
    tempDirs.push(dir);

    expect(readProfile(dir, ['notes', 'media'])).toEqual({
      bundles: ['notes', 'media'],
    });
  });
});
