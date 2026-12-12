import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyRestorePlan } from '../../apps/desktop/src/main/backup/backup-restore';
import {
  applySelectiveRestore,
  planSelectiveRestore,
} from '../../apps/desktop/src/main/backup/backup-restore-selective';
import {
  readRestoreMarker,
  restoreOnStartup,
  writeRestoreMarker,
} from '../../apps/desktop/src/main/backup/backup-restore-startup';

let root: string;

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-selective-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const notesRel = 'data/notes-store/notes/a.md';

async function seedProfile(): Promise<string> {
  const profileDir = path.join(root, 'profile');
  const files: Record<string, string> = {
    [notesRel]: 'old-notes',
    'data/finance-store/finance.db': 'current-finance',
    'data/media-store/media/pic.jpg': 'current-media',
    'package.json': '{"name":"current"}',
  };
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(profileDir, ...relative.split('/'));
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  return profileDir;
}

describe('selective restore', () => {
  it('rejects traversal segments before module filtering', () => {
    for (const badPath of [
      'data/notes-store/../finance-store/finance.db',
      'data/notes-store/./notes/a.md',
      'data//notes-store/notes/a.md',
    ]) {
      const manifest = {
        format: 1,
        files: [{ path: badPath, size: 1, sha256: 'a'.repeat(64) }],
        databases: [],
      };
      expect(() =>
        planSelectiveRestore('/b', '/p', manifest, 's', ['notes']),
      ).toThrow(/不安全/);
    }
  });

  it('filters the plan to the selected modules', () => {
    const manifest = {
      format: 1,
      files: [
        { path: notesRel, size: 1, sha256: 'a'.repeat(64) },
        {
          path: 'data/finance-store/finance.db',
          size: 1,
          sha256: 'b'.repeat(64),
        },
        { path: 'package.json', size: 1, sha256: 'c'.repeat(64) },
      ],
      databases: [],
    };

    const plan = planSelectiveRestore('/b', '/p', manifest, 's', ['notes']);
    expect(plan.files.map((entry) => entry.relative)).toEqual([notesRel]);
    expect(plan.roots).toEqual(['data/notes-store']);
    expect(() =>
      planSelectiveRestore('/b', '/p', manifest, 's', ['media']),
    ).toThrow(/不包含所选模块/);
    expect(() =>
      planSelectiveRestore('/b', '/p', manifest, 's', ['plugins']),
    ).toThrow(/不支持部分恢复/);
  });

  it('replaces selected modules and leaves everything else untouched', async () => {
    const profileDir = await seedProfile();
    const backupDir = path.join(root, 'backup');
    const backupFile = path.join(backupDir, 'profile', ...notesRel.split('/'));
    await fs.mkdir(path.dirname(backupFile), { recursive: true });
    await fs.writeFile(backupFile, 'backup-notes');
    const manifest = {
      format: 1,
      files: [
        {
          path: notesRel,
          size: Buffer.byteLength('backup-notes'),
          sha256: sha256('backup-notes'),
        },
      ],
      databases: [],
    };

    const plan = planSelectiveRestore(backupDir, profileDir, manifest, 's', [
      'notes',
    ]);
    await verifyRestorePlan(plan);
    await applySelectiveRestore(profileDir, plan);

    await expect(
      fs.readFile(path.join(profileDir, ...notesRel.split('/')), 'utf8'),
    ).resolves.toBe('backup-notes');
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/finance-store/finance.db'),
        'utf8',
      ),
    ).resolves.toBe('current-finance');
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/media-store/media/pic.jpg'),
        'utf8',
      ),
    ).resolves.toBe('current-media');
    await expect(
      fs.readFile(path.join(profileDir, 'package.json'), 'utf8'),
    ).resolves.toBe('{"name":"current"}');

    // 安全副本保留被替换模块的旧数据
    await expect(
      fs.readFile(
        path.join(
          profileDir,
          'data.restore-backup-s',
          'data',
          ...notesRel.split('/').slice(1),
        ),
        'utf8',
      ),
    ).resolves.toBe('old-notes');
  });

  it('rolls back selected modules when copying fails', async () => {
    const profileDir = await seedProfile();
    const backupDir = path.join(root, 'backup');
    const manifest = {
      format: 1,
      files: [{ path: notesRel, size: 1, sha256: 'a'.repeat(64) }],
      databases: [],
    };

    const plan = planSelectiveRestore(backupDir, profileDir, manifest, 's', [
      'notes',
    ]);
    await expect(applySelectiveRestore(profileDir, plan)).rejects.toThrow();

    await expect(
      fs.readFile(path.join(profileDir, ...notesRel.split('/')), 'utf8'),
    ).resolves.toBe('old-notes');
    await expect(
      fs.readFile(path.join(profileDir, 'package.json'), 'utf8'),
    ).resolves.toBe('{"name":"current"}');
  });

  it('restores the media module but keeps unbacked videos', async () => {
    const profileDir = path.join(root, 'profile');
    const image = path.join(profileDir, 'data/media-store/media/images/a.png');
    const video = path.join(profileDir, 'data/media-store/media/videos/v.mp4');
    await fs.mkdir(path.dirname(image), { recursive: true });
    await fs.mkdir(path.dirname(video), { recursive: true });
    await fs.writeFile(image, 'old-image');
    await fs.writeFile(video, 'keep-video');

    const backupDir = path.join(root, 'backup');
    const rel = 'data/media-store/media/images/a.png';
    const backupFile = path.join(backupDir, 'profile', ...rel.split('/'));
    await fs.mkdir(path.dirname(backupFile), { recursive: true });
    await fs.writeFile(backupFile, 'backup-image');
    const manifest = {
      format: 1,
      mediaMode: 'no-videos',
      files: [
        {
          path: rel,
          size: Buffer.byteLength('backup-image'),
          sha256: sha256('backup-image'),
        },
      ],
      databases: [],
    };

    const plan = planSelectiveRestore(backupDir, profileDir, manifest, 's', [
      'media',
    ]);
    await verifyRestorePlan(plan);
    await applySelectiveRestore(profileDir, plan);

    await expect(fs.readFile(image, 'utf8')).resolves.toBe('backup-image');
    await expect(fs.readFile(video, 'utf8')).resolves.toBe('keep-video');
  });

  it('rolls back every moved module when writing fails', async () => {
    const profileDir = path.join(root, 'profile');
    for (const [rel, content] of [
      ['data/notes-store/notes/a.md', 'old-notes'],
      ['data/finance-store/finance.db', 'old-finance'],
    ]) {
      const file = path.join(profileDir, ...rel.split('/'));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    }
    const backupDir = path.join(root, 'backup');
    const manifest = {
      format: 1,
      files: [
        { path: 'data/notes-store/notes/a.md', size: 1, sha256: 'a'.repeat(64) },
        {
          path: 'data/finance-store/finance.db',
          size: 1,
          sha256: 'b'.repeat(64),
        },
      ],
      databases: [],
    };

    const plan = planSelectiveRestore(backupDir, profileDir, manifest, 's', [
      'notes',
      'finance',
    ]);
    await expect(applySelectiveRestore(profileDir, plan)).rejects.toThrow();

    await expect(
      fs.readFile(
        path.join(profileDir, 'data/notes-store/notes/a.md'),
        'utf8',
      ),
    ).resolves.toBe('old-notes');
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/finance-store/finance.db'),
        'utf8',
      ),
    ).resolves.toBe('old-finance');
  });

  it('applies a selective marker on startup', async () => {
    const profileDir = await seedProfile();
    const backupDir = path.join(root, 'backup');
    const backupFile = path.join(backupDir, 'profile', ...notesRel.split('/'));
    await fs.mkdir(path.dirname(backupFile), { recursive: true });
    await fs.writeFile(backupFile, 'backup-notes');
    await fs.writeFile(
      path.join(backupDir, 'manifest.json'),
      JSON.stringify({
        format: 1,
        files: [
          {
            path: notesRel,
            size: Buffer.byteLength('backup-notes'),
            sha256: sha256('backup-notes'),
          },
        ],
        databases: [],
      }),
    );
    await writeRestoreMarker(profileDir, {
      backupDir,
      createdAt: '2026-12-12T10:00:00.000Z',
      modules: ['notes'],
    });

    await expect(restoreOnStartup(profileDir)).resolves.toBe(true);
    await expect(
      fs.readFile(path.join(profileDir, ...notesRel.split('/')), 'utf8'),
    ).resolves.toBe('backup-notes');
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/finance-store/finance.db'),
        'utf8',
      ),
    ).resolves.toBe('current-finance');
    await expect(readRestoreMarker(profileDir)).resolves.toBeNull();
  });

  it('parses selective modules from the marker', async () => {
    const profileDir = path.join(root, 'profile');
    await writeRestoreMarker(profileDir, {
      backupDir: '/b',
      createdAt: '2026-12-12T10:00:00.000Z',
      modules: ['notes', 'media'],
    });
    await expect(readRestoreMarker(profileDir)).resolves.toMatchObject({
      modules: ['notes', 'media'],
    });

    await writeRestoreMarker(profileDir, {
      backupDir: '/b',
      createdAt: '2026-12-12T10:00:00.000Z',
      modules: ['plugins' as never],
    });
    const marker = await readRestoreMarker(profileDir);
    // 字段存在但全部非法时保留空数组，不能退化为完整恢复
    expect(marker?.modules).toEqual([]);

    await writeRestoreMarker(profileDir, {
      backupDir: '/b',
      createdAt: '2026-12-12T10:00:00.000Z',
      modules: 'notes' as never,
    });
    expect((await readRestoreMarker(profileDir))?.modules).toEqual([]);
  });

  it('keeps data when the marker has no valid modules', async () => {
    const profileDir = await seedProfile();
    const backupDir = path.join(root, 'backup');
    await fs.mkdir(backupDir, { recursive: true });
    await fs.writeFile(path.join(backupDir, 'manifest.json'), '{}');
    await writeRestoreMarker(profileDir, {
      backupDir,
      createdAt: '2026-12-12T10:00:00.000Z',
      modules: [],
    });

    await expect(restoreOnStartup(profileDir)).resolves.toBe(false);
    await expect(
      fs.readFile(path.join(profileDir, ...notesRel.split('/')), 'utf8'),
    ).resolves.toBe('old-notes');
  });
});
