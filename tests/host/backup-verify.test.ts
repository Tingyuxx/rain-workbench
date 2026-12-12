import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyBackup } from '../../apps/desktop/src/main/backup/backup-verify';

let root: string;

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

async function makeBackup(files: Record<string, string>): Promise<{
  backupDir: string;
  profileDir: string;
}> {
  const backupDir = path.join(root, 'backup');
  const profileDir = path.join(root, 'profile');
  const manifestFiles = [];
  for (const [rel, content] of Object.entries(files)) {
    const dest = path.join(backupDir, 'profile', ...rel.split('/'));
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content, 'utf8');
    manifestFiles.push({
      path: rel,
      size: Buffer.byteLength(content, 'utf8'),
      sha256: sha256(content),
      mtimeMs: 0,
    });
  }
  await fs.writeFile(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify({ format: 1, files: manifestFiles, databases: [] }),
    'utf8',
  );
  return { backupDir, profileDir };
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-verify-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('backup verify', () => {
  it('passes for an intact backup', async () => {
    const { backupDir, profileDir } = await makeBackup({
      'package.json': '{}',
      'data/notes-store/a.md': 'hello',
    });
    const result = await verifyBackup(backupDir, profileDir);
    expect(result).toMatchObject({ ok: true, files: 2, databases: 0 });
  });

  it('fails when a file is tampered', async () => {
    const { backupDir, profileDir } = await makeBackup({
      'data/a.txt': 'hello',
    });
    await fs.writeFile(
      path.join(backupDir, 'profile/data/a.txt'),
      'HELLO',
      'utf8',
    );
    const result = await verifyBackup(backupDir, profileDir);
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('rejects manifests with unsafe paths', async () => {
    const backupDir = path.join(root, 'backup');
    const profileDir = path.join(root, 'profile');
    await fs.mkdir(backupDir, { recursive: true });
    await fs.writeFile(
      path.join(backupDir, 'manifest.json'),
      JSON.stringify({
        format: 1,
        files: [{ path: '../evil', size: 1, sha256: 'x' }],
        databases: [],
      }),
      'utf8',
    );
    const result = await verifyBackup(backupDir, profileDir);
    expect(result.ok).toBe(false);
  });
});
