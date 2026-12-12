import { describe, expect, it } from 'vitest';
import {
  isDatabaseFile,
  isExcludedPath,
  toPosix,
} from '../../apps/desktop-host/src/backup-exclude';

describe('backup exclude rules', () => {
  it('recognises managed database files only under data/', () => {
    expect(isDatabaseFile('data/finance-store/finance.db')).toBe(true);
    expect(isDatabaseFile('data/media-store/media/media.db')).toBe(true);
    expect(isDatabaseFile('package.json')).toBe(false);
    expect(isDatabaseFile('data/notes-store/notes/a.md')).toBe(false);
    expect(isDatabaseFile('other/thing.db')).toBe(false);
  });

  it('excludes databases and WAL side files from plain copy', () => {
    expect(isExcludedPath('data/finance-store/finance.db')).toBe(true);
    expect(isExcludedPath('data/finance-store/finance.db-wal')).toBe(true);
    expect(isExcludedPath('data/finance-store/finance.db-shm')).toBe(true);
    expect(isExcludedPath('data/finance-store/finance.db-journal')).toBe(true);
  });

  it('drops media upload scratch, reconcile marker and caches', () => {
    expect(
      isExcludedPath('data/media-store/media/.uploads/partial.bin'),
    ).toBe(true);
    expect(isExcludedPath('data/media-store/media/.uploads')).toBe(true);
    expect(isExcludedPath('data/media-store/media/.reconciled-at')).toBe(true);
    expect(isExcludedPath('data/update/cache/pkg.zip')).toBe(true);
    expect(isExcludedPath('data/backup/settings.json')).toBe(true);
  });

  it('excludes secrets, restore artifacts and temp files', () => {
    expect(isExcludedPath('ai/key.bin')).toBe(true);
    expect(isExcludedPath('.restore-pending.json')).toBe(true);
    expect(isExcludedPath('data.restore-backup-20260101/data/x')).toBe(true);
    expect(isExcludedPath('.workbench-tmp-20260101/profile')).toBe(true);
    expect(isExcludedPath('data/notes-store/.note.abc.tmp')).toBe(true);
  });

  it('excludes chromium runtime storage directories at profile top level', () => {
    expect(isExcludedPath('Local Storage/leveldb/000003.log')).toBe(true);
    expect(isExcludedPath('IndexedDB/abc.db')).toBe(true);
    expect(isExcludedPath('Cache/Cache_Data/x')).toBe(true);
    expect(isExcludedPath('Session Storage/0001.log')).toBe(true);
    expect(isExcludedPath('GPUCache/data_0')).toBe(true);
    // userData 根散落的 Chromium 单文件
    expect(isExcludedPath('Preferences')).toBe(true);
    expect(isExcludedPath('Local State')).toBe(true);
    expect(isExcludedPath('declarative_performance_observer.db')).toBe(true);
  });

  it('keeps real user data', () => {
    expect(isExcludedPath('package.json')).toBe(false);
    expect(isExcludedPath('workbench.patch.yml')).toBe(false);
    expect(isExcludedPath('data/notes-store/notes/a.md')).toBe(false);
    expect(isExcludedPath('data/nav-store/data.json')).toBe(false);
    expect(isExcludedPath('data/ai-core/sessions/s1.jsonl')).toBe(false);
    expect(isExcludedPath('data/media-store/media/images/a.png')).toBe(false);
    // 名称里含 logs 但不是根层目录，不能误杀
    expect(isExcludedPath('data/notes-store/logs/a.md')).toBe(false);
  });

  it('normalises separators', () => {
    expect(toPosix('./data/a.md')).toBe('data/a.md');
  });
});
