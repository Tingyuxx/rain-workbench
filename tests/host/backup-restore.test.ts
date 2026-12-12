import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyRestore,
  planRestore,
  safeRelative,
  verifyRestorePlan,
} from '../../apps/desktop/src/main/backup/backup-restore';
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
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-restore-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('restore planning', () => {
  it('builds file and database targets inside the profile', () => {
    const manifest = {
      format: 1,
      files: [{ path: 'package.json', size: 2, sha256: 'a'.repeat(64) }],
      databases: [{ path: 'data/x/x.db', size: 3, sha256: 'b'.repeat(64) }],
    };
    const plan = planRestore('/backup', '/profile', manifest, '20260101-000000');
    expect(plan.files[0]).toMatchObject({
      relative: 'package.json',
      source: path.join('/backup', 'profile', 'package.json'),
      target: path.resolve('/profile', 'package.json'),
    });
    expect(plan.databases[0].source).toBe(
      path.join('/backup', 'db', 'data', 'x', 'x.db'),
    );
    expect(plan.databases[0].target).toBe(
      path.resolve('/profile', 'data', 'x', 'x.db'),
    );
    expect(plan.safetyName).toBe('data.restore-backup-20260101-000000');
  });

  it('exposes the app version recorded in the manifest', () => {
    const plan = planRestore(
      '/b',
      '/p',
      {
        format: 1,
        files: [],
        databases: [],
        appVersion: '2026.12.11.5',
      },
      's',
    );
    expect(plan.appVersion).toBe('2026.12.11.5');
    const legacy = planRestore(
      '/b',
      '/p',
      { format: 1, files: [], databases: [] },
      's',
    );
    expect(legacy.appVersion).toBeNull();
  });

  it('rejects unsafe, duplicate or unsupported manifests', () => {
    const base = { format: 1, databases: [] as unknown[] };
    expect(() =>
      planRestore('/b', '/p', { ...base, files: [{ path: '../evil' }] }, 's'),
    ).toThrow(/不安全/);
    expect(() =>
      planRestore('/b', '/p', { ...base, files: [{ path: '/abs' }] }, 's'),
    ).toThrow(/不安全/);
    expect(() =>
      planRestore(
        '/b',
        '/p',
        {
          ...base,
          files: [{ path: 'a.txt' }, { path: 'a.txt' }],
        },
        's',
      ),
    ).toThrow(/重复/);
    expect(() =>
      planRestore('/b', '/p', { format: 2, files: [], databases: [] }, 's'),
    ).toThrow(/格式/);
  });

  it('safeRelative keeps paths inside root', () => {
    expect(safeRelative('/root', 'a/b.txt')).toBe(
      path.resolve('/root', 'a/b.txt'),
    );
    expect(safeRelative('/root', '..')).toBeNull();
    expect(safeRelative('/root', '../x')).toBeNull();
    expect(safeRelative('/root', '')).toBeNull();
  });
});

describe('restore verification and apply', () => {
  it('verifies sha256 and rejects tampering', async () => {
    const backupDir = path.join(root, 'backup');
    const profileFile = path.join(backupDir, 'profile', 'data', 'a.txt');
    await fs.mkdir(path.dirname(profileFile), { recursive: true });
    await fs.writeFile(profileFile, 'hello', 'utf8');
    const manifest = {
      format: 1,
      files: [{ path: 'data/a.txt', size: 5, sha256: sha256('hello') }],
      databases: [],
    };
    const plan = planRestore(backupDir, path.join(root, 'profile'), manifest, 's');
    await expect(verifyRestorePlan(plan)).resolves.toBeUndefined();

    await fs.writeFile(profileFile, 'HELLO', 'utf8');
    await expect(verifyRestorePlan(plan)).rejects.toThrow(/校验失败|大小不符/);

    const missingSha = planRestore(
      backupDir,
      path.join(root, 'profile'),
      {
        format: 1,
        files: [{ path: 'data/a.txt', size: 5, sha256: '' }],
        databases: [],
      },
      's',
    );
    await expect(verifyRestorePlan(missingSha)).rejects.toThrow(/校验值/);
  });

  it('replaces data, restores databases and keeps settings', async () => {
    const profileDir = path.join(root, 'profile');
    const backupDir = path.join(root, 'backup');
    await fs.mkdir(path.join(profileDir, 'data', 'backup'), {
      recursive: true,
    });
    await fs.writeFile(path.join(profileDir, 'data', 'old.txt'), 'old');
    await fs.writeFile(
      path.join(profileDir, 'data', 'backup', 'settings.json'),
      '{"targetDir":"D:/x"}',
    );
    await fs.mkdir(path.join(backupDir, 'profile', 'data'), {
      recursive: true,
    });
    await fs.writeFile(path.join(backupDir, 'profile', 'data', 'new.txt'), 'new');
    await fs.writeFile(path.join(backupDir, 'profile', 'package.json'), '{}');
    await fs.mkdir(path.join(backupDir, 'db', 'data', 'finance-store'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(backupDir, 'db', 'data', 'finance-store', 'finance.db'),
      'DB',
    );

    const manifest = {
      format: 1,
      files: [
        { path: 'data/new.txt', size: 3, sha256: sha256('new') },
        { path: 'package.json', size: 2, sha256: sha256('{}') },
      ],
      databases: [
        {
          path: 'data/finance-store/finance.db',
          size: 2,
          sha256: sha256('DB'),
        },
      ],
    };
    const plan = planRestore(backupDir, profileDir, manifest, '20260101-000000');
    await verifyRestorePlan(plan);
    await applyRestore(profileDir, plan);

    await expect(
      fs.readFile(path.join(profileDir, 'data', 'new.txt'), 'utf8'),
    ).resolves.toBe('new');
    await expect(
      fs.readFile(path.join(profileDir, 'data', 'old.txt'), 'utf8'),
    ).rejects.toThrow();
    await expect(
      fs.readFile(path.join(profileDir, 'package.json'), 'utf8'),
    ).resolves.toBe('{}');
    // 数据库快照回填
    await expect(
      fs.readFile(
        path.join(profileDir, 'data', 'finance-store', 'finance.db'),
        'utf8',
      ),
    ).resolves.toBe('DB');
    // 备份设置从安全副本回填，不被重置
    await expect(
      fs.readFile(
        path.join(profileDir, 'data', 'backup', 'settings.json'),
        'utf8',
      ),
    ).resolves.toBe('{"targetDir":"D:/x"}');
    // 旧 data 被挪到安全副本
    await expect(
      fs.readFile(
        path.join(
          profileDir,
          'data.restore-backup-20260101-000000',
          'old.txt',
        ),
        'utf8',
      ),
    ).resolves.toBe('old');
  });
});

describe('restore on startup', () => {
  it('applies a pending marker and clears it', async () => {
    const profileDir = path.join(root, 'profile');
    const backupDir = path.join(root, 'backup');
    await fs.mkdir(path.join(profileDir, 'data'), { recursive: true });
    await fs.mkdir(path.join(backupDir, 'profile', 'data'), {
      recursive: true,
    });
    await fs.writeFile(path.join(backupDir, 'profile', 'data', 'restored.txt'), 'ok');
    await fs.writeFile(
      path.join(backupDir, 'manifest.json'),
      JSON.stringify({
        format: 1,
        files: [
          { path: 'data/restored.txt', size: 2, sha256: sha256('ok') },
        ],
        databases: [],
      }),
    );
    await writeRestoreMarker(profileDir, {
      backupDir,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    await expect(restoreOnStartup(profileDir)).resolves.toBe(true);
    await expect(
      fs.readFile(path.join(profileDir, 'data', 'restored.txt'), 'utf8'),
    ).resolves.toBe('ok');
    await expect(readRestoreMarker(profileDir)).resolves.toBeNull();
  });

  it('reports failure and clears the marker when the backup is broken', async () => {
    const profileDir = path.join(root, 'profile');
    await fs.mkdir(profileDir, { recursive: true });
    await writeRestoreMarker(profileDir, {
      backupDir: path.join(root, 'missing'),
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const messages: string[] = [];
    await expect(
      restoreOnStartup(profileDir, {
        showError: (message) => messages.push(message),
      }),
    ).resolves.toBe(false);
    expect(messages).toHaveLength(1);
    await expect(readRestoreMarker(profileDir)).resolves.toBeNull();
  });

  it('keeps current videos when restoring a no-videos backup', async () => {
    const profileDir = path.join(root, 'profile');
    const backupDir = path.join(root, 'backup');
    await fs.mkdir(
      path.join(profileDir, 'data/media-store/media/videos'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(profileDir, 'data/media-store/media/videos/clip.mp4'),
      'VIDEO',
    );
    await fs.mkdir(path.join(backupDir, 'profile/data/notes'), {
      recursive: true,
    });
    await fs.writeFile(path.join(backupDir, 'profile/data/notes/a.md'), 'A');
    const manifest = {
      format: 1,
      mediaMode: 'no-videos',
      files: [{ path: 'data/notes/a.md', size: 1, sha256: sha256('A') }],
      databases: [],
    };
    const plan = planRestore(backupDir, profileDir, manifest, 's');
    await applyRestore(profileDir, plan);
    await expect(
      fs.readFile(path.join(profileDir, 'data/notes/a.md'), 'utf8'),
    ).resolves.toBe('A');
    // 未备份的视频原文件被保留
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/media-store/media/videos/clip.mp4'),
        'utf8',
      ),
    ).resolves.toBe('VIDEO');
  });

  it('keeps current media when restoring a data-only backup', async () => {
    const profileDir = path.join(root, 'profile');
    const backupDir = path.join(root, 'backup');
    await fs.mkdir(
      path.join(profileDir, 'data/media-store/media/images'),
      { recursive: true },
    );
    await fs.writeFile(
      path.join(profileDir, 'data/media-store/media/images/a.png'),
      'IMG',
    );
    await fs.mkdir(path.join(backupDir, 'profile/data/notes'), {
      recursive: true,
    });
    await fs.writeFile(path.join(backupDir, 'profile/data/notes/a.md'), 'A');
    const manifest = {
      format: 1,
      media: false,
      files: [{ path: 'data/notes/a.md', size: 1, sha256: sha256('A') }],
      databases: [],
    };
    const plan = planRestore(backupDir, profileDir, manifest, 's');
    await applyRestore(profileDir, plan);
    await expect(
      fs.readFile(
        path.join(profileDir, 'data/media-store/media/images/a.png'),
        'utf8',
      ),
    ).resolves.toBe('IMG');
  });
});
