import type { UpdateService } from './update-service';

interface UpdateSchedulerOptions {
  delayMs?: number;
  intervalMs?: number;
  minIntervalMs?: number;
  failureRetryMs?: number;
  now?: () => number;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * 启动后延迟检查一次，之后定时检查；同一次自动检查至少间隔 minIntervalMs。
 * 返回的函数可挂到窗口聚焦事件上，复用同一套节流。
 */
export function createUpdateScheduler(
  service: UpdateService,
  options: UpdateSchedulerOptions = {},
): () => void {
  const delayMs = options.delayMs ?? 5_000;
  const intervalMs = options.intervalMs ?? 6 * 60 * 60 * 1000;
  const minIntervalMs = options.minIntervalMs ?? DAY;
  const failureRetryMs = options.failureRetryMs ?? 15 * 60 * 1000;
  const now = options.now ?? Date.now;

  const maybeCheck = (): void => {
    const preferences = service.getState().preferences;
    if (!preferences.autoCheck) return;
    const stamp = preferences.lastCheckFailed
      ? preferences.lastAttemptAt
      : preferences.lastCheckedAt;
    const interval = preferences.lastCheckFailed
      ? failureRetryMs
      : minIntervalMs;
    if (stamp) {
      const last = Date.parse(stamp);
      if (Number.isFinite(last) && now() - last < interval) return;
    }
    void service.check({ background: true });
  };

  const first = setTimeout(maybeCheck, delayMs);
  const timer = setInterval(maybeCheck, intervalMs);
  first.unref?.();
  timer.unref?.();
  return maybeCheck;
}
