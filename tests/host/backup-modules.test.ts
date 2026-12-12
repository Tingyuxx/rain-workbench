import { describe, expect, it } from 'vitest';
import { moduleForPath } from '@workbench/shared/backup/modules';
import { BackupModuleTracker } from '../../apps/desktop-host/src/backup-modules';

describe('backup module mapping', () => {
  it('maps profile paths to feature modules', () => {
    expect(moduleForPath('data/notes-store/notes/a.md')).toBe('notes');
    expect(moduleForPath('data/media-store/media/videos/a.mp4')).toBe('media');
    expect(moduleForPath('data/finance-store/finance.db')).toBe('finance');
    expect(moduleForPath('data/habits-store/data.json')).toBe('habits');
    expect(moduleForPath('data/nav-store/nav.json')).toBe('navigation');
    expect(moduleForPath('data/ai-core/sessions/a.jsonl')).toBe('ai');
    expect(moduleForPath('data/_shared/storage.db')).toBe('other');
    expect(moduleForPath('data/update/settings.json')).toBe('other');
    expect(moduleForPath('data/some-plugin/config.json')).toBe('plugins');
    expect(moduleForPath('data/notes-store-extra/data.json')).toBe('plugins');
    expect(moduleForPath('package.json')).toBe('other');
    expect(moduleForPath('workbench.patch.yml')).toBe('other');
  });

  it('normalises Windows separators', () => {
    expect(moduleForPath('data\\notes-store\\notes\\a.md')).toBe('notes');
  });
});

describe('backup module tracker', () => {
  it('accumulates totals and done counts in a fixed order', () => {
    const tracker = new BackupModuleTracker();
    tracker.addTotal('data/media-store/media/a.jpg', 1000);
    tracker.addTotal('data/notes-store/notes/a.md', 100);
    tracker.addTotal('data/notes-store/notes/b.md', 50);
    tracker.addTotal('data/finance-store/finance.db', 200);
    tracker.addTotal('data/habits-store/data.json', 10);

    expect(tracker.addDone('data/notes-store/notes/a.md', 100)).toBe('notes');
    expect(tracker.addDone('data/finance-store/finance.db', 200)).toBe(
      'finance',
    );

    const modules = tracker.snapshot();
    expect(modules.map((module) => module.id)).toEqual([
      'notes',
      'media',
      'finance',
      'habits',
    ]);
    expect(modules[0]).toEqual({
      id: 'notes',
      filesDone: 1,
      filesTotal: 2,
      bytesDone: 100,
      bytesTotal: 150,
    });
    expect(modules[1]).toEqual({
      id: 'media',
      filesDone: 0,
      filesTotal: 1,
      bytesDone: 0,
      bytesTotal: 1000,
    });
    expect(modules[2]).toEqual({
      id: 'finance',
      filesDone: 1,
      filesTotal: 1,
      bytesDone: 200,
      bytesTotal: 200,
    });
  });

  it('omits modules with no content', () => {
    const tracker = new BackupModuleTracker();
    tracker.addTotal('package.json', 5);
    expect(tracker.snapshot().map((module) => module.id)).toEqual(['other']);
  });
});
