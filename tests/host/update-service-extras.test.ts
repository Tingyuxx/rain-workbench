import { describe, expect, it } from 'vitest';
import type { UpdatePreferences } from '@workbench/shared/update/update';
import { FakeUpdater, createService } from './update-test-helpers';

describe('update service preferences and recovery', () => {
  it('captures release metadata and updates preferences', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', {
        version: '2026.12.6-2',
        releaseNotes: '<b>修复</b>若干问题\n\n新增更新说明',
        releaseDate: '2026-12-11T00:00:00.000Z',
        files: [{ size: 100 }, { size: 200 }],
      });
    };

    const state = await service.check();

    expect(state).toMatchObject({
      phase: 'available',
      releaseDate: '2026-12-11T00:00:00.000Z',
      updateSize: 200,
      releaseUrl: 'https://github.com/example/releases/tag/v2026.12.06.2',
    });
    expect(state.releaseNotes).toEqual(['修复若干问题', '新增更新说明']);
    expect(state.preferences.lastCheckedAt).toBeTruthy();
  });

  it('converts markdown release notes to readable plain text', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', {
        version: '2026.12.6-2',
        releaseNotes:
          '### 新增\n\n- **修复**若干问题\n- [查看详情](https://example.com)\n\n`v1.2`',
      });
    };

    const state = await service.check();
    const text = (state.releaseNotes ?? []).join('\n');

    expect(text).toContain('新增');
    expect(text).toContain('• 修复若干问题');
    expect(text).toContain('• 查看详情');
    expect(text).not.toContain('###');
    expect(text).not.toContain('**');
    expect(text).not.toContain('https://');
  });

  it('records failed attempts separately from successful checks', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkError = new Error('offline');

    await service.check({ background: true });
    let preferences = service.getState().preferences;
    expect(preferences.lastCheckFailed).toBe(true);
    expect(preferences.lastAttemptAt).toBeTruthy();
    expect(preferences.lastCheckedAt).toBeNull();

    updater.checkError = null;
    updater.checkImpl = () => {
      updater.emit('update-not-available', { version: '2026.12.6-1' });
    };
    await service.check();
    preferences = service.getState().preferences;
    expect(preferences.lastCheckFailed).toBe(false);
    expect(preferences.lastCheckedAt).toBeTruthy();
  });

  it('skips a version, snoozes it and lets a manual check bypass snooze', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };

    await service.check();
    const skipped = await service.skipVersion();
    expect(skipped).toMatchObject({ phase: 'skipped' });
    expect(skipped.preferences.skippedVersion).toBe('v2026.12.06.2');

    const again = await service.check();
    expect(again.phase).toBe('skipped');

    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-3' });
    };
    const newer = await service.check();
    expect(newer).toMatchObject({
      phase: 'available',
      availableVersion: 'v2026.12.06.3',
    });

    const snoozed = await service.snooze();
    expect(snoozed).toMatchObject({ phase: 'snoozed' });
    expect(snoozed.preferences.snoozeVersion).toBe('v2026.12.06.3');

    const background = await service.check({ background: true });
    expect(background.phase).toBe('snoozed');

    const manual = await service.check();
    expect(manual.phase).toBe('available');
  });

  it('keeps automatic check failures quiet until a manual retry', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkError = new Error('offline');

    const automatic = await service.check({ background: true });
    expect(automatic).toMatchObject({ phase: 'idle' });
    expect(automatic.message).toContain('自动检查失败');

    const manual = await service.check();
    expect(manual.phase).toBe('error');
  });

  it('does not surface a background error emitted before rejection', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater);
    updater.checkError = new Error('offline');
    updater.emitErrorBeforeThrow = true;

    const automatic = await service.check({ background: true });
    expect(automatic).toMatchObject({ phase: 'idle' });
    expect(automatic.message).toContain('自动检查失败');

    const manual = await service.check();
    expect(manual.phase).toBe('error');
  });

  it('fetches release notes when the update metadata has none', async () => {
    const updater = new FakeUpdater();
    const service = createService(updater, {
      fetchReleaseNotes: async () => ({
        notes: ['来自 GitHub 的说明'],
        publishedAt: '2026-12-11T00:00:00.000Z',
        size: 300,
      }),
    });
    updater.checkImpl = () => {
      updater.emit('update-available', { version: '2026.12.6-2' });
    };

    await service.check();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(service.getState()).toMatchObject({
      releaseNotes: ['来自 GitHub 的说明'],
      releaseDate: '2026-12-11T00:00:00.000Z',
      updateSize: 300,
    });
  });

  it('reports the previous version once after an update', () => {
    const updater = new FakeUpdater();
    const service = createService(updater, {
      preferences: { lastRunVersion: 'v2026.12.05.3' },
    });
    expect(service.getState().updatedFromVersion).toBe('v2026.12.05.3');

    const same = createService(updater, {
      preferences: { lastRunVersion: 'v2026.12.06.1' },
    });
    expect(same.getState().updatedFromVersion).toBeUndefined();
  });

  it('persists preference changes', async () => {
    const updater = new FakeUpdater();
    const saved: UpdatePreferences[] = [];
    const service = createService(updater, {
      savePreferences: (preferences) => saved.push(preferences),
    });

    const state = await service.setPreferences({ autoDownload: true });

    expect(state.preferences.autoDownload).toBe(true);
    expect(saved.at(-1)?.autoDownload).toBe(true);
  });
});
