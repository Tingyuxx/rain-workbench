import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeRestoreDiff,
  RestoreDiffCancelledError,
} from '../../apps/desktop/src/main/backup/backup-restore-diff';

const temps: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-diff-'));
  temps.push(dir);
  return dir;
}

async function write(root: string, rel: string, content: string): Promise<void> {
  const target = path.join(root, ...rel.split('/'));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

function sha(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

interface FileSpec {
  path: string;
  content?: string;
  size?: number;
  sha256?: string;
}

function manifestWith(
  files: FileSpec[],
  mediaMode: 'all' | 'no-videos' | 'data-only' = 'all',
): Record<string, unknown> {
  return {
    format: 1,
    kind: 'manual',
    appVersion: '2026.12.13-1',
    createdAt: '2026-12-13T01:00:00.000Z',
    media: mediaMode !== 'data-only',
    mediaMode,
    totalBytes: 0,
    databases: [],
    files: files.map((file) => ({
      path: file.path,
      size: file.size ?? Buffer.byteLength(file.content ?? ''),
      sha256: file.sha256 ?? sha(file.content ?? ''),
    })),
  };
}

async function setup(
  manifest: Record<string, unknown>,
): Promise<{ profile: string; backup: string }> {
  const profile = await tempDir();
  const backup = await tempDir();
  await fs.writeFile(
    path.join(backup, 'manifest.json'),
    JSON.stringify(manifest),
  );
  return { profile, backup };
}

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) =>
      fs.rm(dir, { recursive: true, force: true }).catch(() => {}),
    ),
  );
});

describe('computeRestoreDiff', () => {
  it('classifies added / modified(size) / modified(hash) / unchanged / deleted', async () => {
    const { profile, backup } = await setup(
      manifestWith([
        { path: 'data/notes-store/notes/same.md', content: 'same' },
        { path: 'data/notes-store/notes/modsize.md', content: 'abc' },
        { path: 'data/notes-store/notes/modhash.md', content: 'abc' },
        { path: 'data/notes-store/notes/new.md', content: 'hello' },
      ]),
    );
    await write(profile, 'data/notes-store/notes/same.md', 'same');
    await write(profile, 'data/notes-store/notes/modsize.md', 'abcd');
    await write(profile, 'data/notes-store/notes/modhash.md', 'abd');
    await write(profile, 'data/notes-store/notes/gone.md', 'bye');

    const diff = await computeRestoreDiff({ profileDir: profile, backupDir: backup });

    expect(diff.added).toBe(1);
    expect(diff.modified).toBe(2);
    expect(diff.deleted).toBe(1);
    expect(diff.unchanged).toBe(1);
    expect(diff.unverified).toBe(0);
    expect(diff.truncated).toBe(false);
    expect(diff.addedBytes).toBe(5);
    expect(diff.modifiedBytes).toBe(6);
    expect(diff.deletedBytes).toBe(3);

    const status = (rel: string): string | undefined =>
      diff.entries.find((entry) => entry.relative === rel)?.status;
    expect(status('data/notes-store/notes/new.md')).toBe('added');
    expect(status('data/notes-store/notes/modsize.md')).toBe('modified');
    expect(status('data/notes-store/notes/modhash.md')).toBe('modified');
    expect(status('data/notes-store/notes/gone.md')).toBe('deleted');
    expect(status('data/notes-store/notes/same.md')).toBeUndefined();
  });

  it('limits scanning to the selected modules', async () => {
    const { profile, backup } = await setup(
      manifestWith([
        { path: 'data/notes-store/notes/n.md', content: 'n' },
        { path: 'data/finance-store/finance.json', content: 'f' },
      ]),
    );
    await write(profile, 'data/notes-store/notes/n.md', 'n');
    await write(profile, 'data/notes-store/notes/extra.md', 'x');
    await write(profile, 'data/finance-store/finance.json', 'f');
    await write(profile, 'data/finance-store/extra.json', 'y');

    const diff = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
      modules: ['notes'],
    });

    expect(diff.deleted).toBe(1);
    expect(diff.entries.map((entry) => entry.relative)).toEqual([
      'data/notes-store/notes/extra.md',
    ]);
    expect(diff.entries[0].module).toBe('notes');
  });

  it('keeps unbacked videos when media mode is no-videos', async () => {
    const { profile, backup } = await setup(
      manifestWith(
        [{ path: 'data/media-store/media/images/keep.png', content: 'img' }],
        'no-videos',
      ),
    );
    await write(profile, 'data/media-store/media/images/keep.png', 'img');
    await write(profile, 'data/media-store/media/images/extra.png', 'e');
    await write(profile, 'data/media-store/media/videos/old.mp4', 'vid');

    const diff = await computeRestoreDiff({ profileDir: profile, backupDir: backup });

    expect(diff.deleted).toBe(1);
    expect(diff.entries.map((entry) => entry.relative)).toEqual([
      'data/media-store/media/images/extra.png',
    ]);
  });

  it('keeps all media when media mode is data-only', async () => {
    const { profile, backup } = await setup(
      manifestWith(
        [{ path: 'data/notes-store/notes/n.md', content: 'n' }],
        'data-only',
      ),
    );
    await write(profile, 'data/notes-store/notes/n.md', 'n');
    await write(profile, 'data/media-store/media/images/x.png', 'x');

    const diff = await computeRestoreDiff({ profileDir: profile, backupDir: backup });

    expect(diff.deleted).toBe(0);
    expect(diff.unchanged).toBe(1);
  });

  it('compares large media by size only', async () => {
    const { profile, backup } = await setup(
      manifestWith([
        {
          path: 'data/media-store/media/images/big.jpg',
          size: 10,
          sha256: sha('AAAAAAAAAA'),
        },
      ]),
    );
    await write(profile, 'data/media-store/media/images/big.jpg', 'BBBBBBBBBB');

    const quick = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
      largeMediaBytes: 5,
    });
    expect(quick.modified).toBe(0);
    expect(quick.unchanged).toBe(1);

    const precise = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
      largeMediaBytes: 100,
    });
    expect(precise.modified).toBe(1);
    expect(precise.unchanged).toBe(0);
  });

  it('caps returned entries and reports truncation', async () => {
    const files: FileSpec[] = [];
    for (let i = 0; i < 5; i += 1) {
      files.push({ path: `data/notes-store/notes/a${i}.md`, content: 'x' });
    }
    const { profile, backup } = await setup(manifestWith(files));

    const diff = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
      maxEntries: 2,
    });

    expect(diff.added).toBe(5);
    expect(diff.truncated).toBe(true);
    expect(diff.entries).toHaveLength(2);
  });

  it('ignores excluded runtime files when scanning deletions', async () => {
    const { profile, backup } = await setup(
      manifestWith([{ path: 'data/notes-store/notes/n.md', content: 'n' }]),
    );
    await write(profile, 'data/notes-store/notes/n.md', 'n');
    await write(profile, 'data/media-store/media/.uploads/part', 'x');
    await write(profile, 'data/update/cache/pkg.zip', 'x');
    await write(profile, 'data/backup/settings.json', '{}');
    await write(profile, 'data/notes-store/.note.abc.tmp', 'x');
    await write(profile, 'data.restore-backup-20260101/data/x', 'x');

    const diff = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
    });

    expect(diff.deleted).toBe(0);
    expect(diff.entries).toHaveLength(0);
  });

  it('includes databases in added / modified / deleted', async () => {
    const manifest = {
      ...manifestWith([
        { path: 'data/notes-store/notes/n.md', content: 'n' },
      ]),
      databases: [
        { path: 'data/finance-store/finance.db', size: 3, sha256: sha('abc') },
      ],
    };
    const { profile, backup } = await setup(manifest);
    await write(profile, 'data/notes-store/notes/n.md', 'n');
    await write(profile, 'data/finance-store/finance.db', 'abcd');
    await write(profile, 'data/habits-store/extra.db', 'zz');

    const diff = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
    });

    expect(diff.modified).toBe(1);
    expect(diff.deleted).toBe(1);
    const finance = diff.entries.find(
      (entry) => entry.relative === 'data/finance-store/finance.db',
    );
    expect(finance?.status).toBe('modified');
    expect(finance?.database).toBe(true);
    const extra = diff.entries.find(
      (entry) => entry.relative === 'data/habits-store/extra.db',
    );
    expect(extra?.status).toBe('deleted');
  });

  it('marks unreadable targets as unverified modifications', async () => {
    const { profile, backup } = await setup(
      manifestWith([
        { path: 'data/notes-store/notes/weird.md', content: 'hello' },
      ]),
    );
    await fs.mkdir(path.join(profile, 'data/notes-store/notes/weird.md'), {
      recursive: true,
    });

    const diff = await computeRestoreDiff({
      profileDir: profile,
      backupDir: backup,
    });

    expect(diff.modified).toBe(1);
    expect(diff.unverified).toBe(1);
  });

  it('aborts when superseded by a newer request', async () => {
    const { profile, backup } = await setup(
      manifestWith([{ path: 'data/notes-store/notes/n.md', content: 'n' }]),
    );
    await write(profile, 'data/notes-store/notes/n.md', 'n');

    await expect(
      computeRestoreDiff({
        profileDir: profile,
        backupDir: backup,
        isCancelled: () => true,
      }),
    ).rejects.toBeInstanceOf(RestoreDiffCancelledError);
  });
});
