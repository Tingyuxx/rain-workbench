import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUpdateScheduler } from '../../apps/desktop/src/main/update/update-scheduler';
import type { UpdateService } from '../../apps/desktop/src/main/update/update-service';
import {
  DEFAULT_UPDATE_PREFERENCES,
  type UpdatePreferences,
  type UpdateState,
} from '@workbench/shared/update/update';

function makeService(preferences: Partial<UpdatePreferences>) {
  const checks: Array<{ background?: boolean } | undefined> = [];
  let current = {
    ...DEFAULT_UPDATE_PREFERENCES,
    ...preferences,
  };
  const service = {
    getState: () => ({ preferences: current }) as UpdateState,
    check: async (options?: { background?: boolean }) => {
      checks.push(options);
      current = { ...current, lastCheckedAt: new Date().toISOString() };
      return {} as UpdateState;
    },
  } as unknown as UpdateService;
  return { service, checks };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('update scheduler', () => {
  it('checks after the startup delay and honors the daily throttle', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00.000Z'));
    const { service, checks } = makeService({
      lastCheckedAt: '2026-12-10T09:00:00.000Z',
    });
    const maybeCheck = createUpdateScheduler(service);

    await vi.advanceTimersByTimeAsync(4_999);
    expect(checks).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(checks).toEqual([{ background: true }]);

    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(checks).toHaveLength(1);

    maybeCheck();
    expect(checks).toHaveLength(1);
  });

  it('retries a failed check after the short failure interval', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-11T10:00:00.000Z'));
    const { service, checks } = makeService({
      lastCheckFailed: true,
      lastAttemptAt: '2026-12-11T09:55:00.000Z',
    });
    const maybeCheck = createUpdateScheduler(service);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(checks).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(11 * 60 * 1000);
    maybeCheck();
    expect(checks).toEqual([{ background: true }]);
  });

  it('does nothing when auto check is disabled', async () => {
    vi.useFakeTimers();
    const { service, checks } = makeService({ autoCheck: false });
    createUpdateScheduler(service);

    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(checks).toHaveLength(0);
  });
});
