import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkReleaseArtifacts,
  tagToPackageVersion,
} from '../../scripts/check-release-artifacts.mjs';

let root: string;
let releaseDir: string;

function write(file: string, content = ''): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-release-'));
  releaseDir = path.join(root, 'release');
  write(
    path.join(root, 'package.json'),
    JSON.stringify({ version: '2026.12.11-1' }),
  );
  write(
    path.join(releaseDir, 'latest.yml'),
    'version: 2026.12.11-1\nfiles:\n  - url: app.exe\n',
  );
  write(path.join(releaseDir, 'TingyuWorkbench-Setup-2026.12.11-1.exe'));
  write(
    path.join(releaseDir, 'TingyuWorkbench-Setup-2026.12.11-1.exe.blockmap'),
  );
  write(
    path.join(releaseDir, 'win-unpacked', 'resources', 'app-update.yml'),
  );
  write(
    path.join(releaseDir, 'SHA256SUMS.txt'),
    'abc  TingyuWorkbench-Setup-2026.12.11-1.exe\n',
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('release artifacts', () => {
  it('maps release tags to package versions', () => {
    expect(tagToPackageVersion('v2026.12.11.1')).toBe('2026.12.11-1');
    expect(tagToPackageVersion('v2026.1.2.12')).toBe('2026.1.2-12');
    expect(tagToPackageVersion('bad')).toBeNull();
  });

  it('accepts a complete release directory', () => {
    expect(checkReleaseArtifacts(releaseDir, root)).toEqual({
      ok: true,
      errors: [],
      packageVersion: '2026.12.11-1',
    });
  });

  it('rejects version mismatch and missing artifacts', () => {
    write(path.join(releaseDir, 'latest.yml'), 'version: 2026.12.11-2\n');
    fs.rmSync(
      path.join(releaseDir, 'TingyuWorkbench-Setup-2026.12.11-1.exe.blockmap'),
    );

    const result = checkReleaseArtifacts(releaseDir, root);
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toContain('不一致');
    expect(result.errors.join('\n')).toContain('blockmap');
  });
});
