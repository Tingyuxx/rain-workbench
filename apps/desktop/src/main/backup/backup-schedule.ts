import {
  computeBackupHealth,
  initialAutoDelayMs,
  localDateKey,
  retryDelayMs,
} from '@workbench/shared/backup/health';
import type { BackupService } from './backup-service';

const DEFAULT_DELAY_MS = 30_000;
/** 与手动备份/校验撞车时的重试间隔（不计入失败退避）。 */
const BUSY_RETRY_MS = 15 * 60_000;

export interface BackupSchedulerOptions {
  service: BackupService;
  /** 启动后延迟毫秒；优先级：本参数 > 环境变量 > settings.autoDelayMs。 */
  delayMs?: number;
  now?: () => Date;
  /** 退避重试全部失败后回调（用于桌面通知）。 */
  onFailure?: (error: unknown) => void;
  /** 超期未成功或从未成功时回调（每天最多一次）。 */
  onStale?: (body: string) => void;
}

/**
 * 自动备份调度：启动补跑 + 每日 00:01 巡检 + 失败退避（15m/1h/4h）。
 * 定时器 unref，不阻止应用退出。
 */
export function startBackupScheduler(options: BackupSchedulerOptions): {
  stop: () => void;
} {
  const now = options.now ?? (() => new Date());
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retries = 0;
  let retryDay: string | null = null;

  const schedule = (delay: number): void => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void tick();
    }, Math.max(0, delay));
    timer.unref?.();
  };

  const scheduleNextMidnight = (): void => {
    const current = now();
    const next = new Date(
      current.getFullYear(),
      current.getMonth(),
      current.getDate() + 1,
      0,
      1,
      0,
      0,
    );
    schedule(next.getTime() - current.getTime());
  };

  const checkStale = async (): Promise<void> => {
    try {
      const { settings, status } = await options.service.health();
      if (!settings.enabled || settings.staleAlertDays <= 0) return;
      const health = computeBackupHealth(settings, status, now());
      if (health.level !== 'stale' && health.level !== 'never') return;
      const today = localDateKey(now());
      if (status.lastStaleNoticeDate === today) return;
      await options.service.recordStaleNotice(today);
      const body =
        health.ageDays === null
          ? '还没有成功完成过备份，请打开设置检查备份目录与磁盘空间。'
          : `上次成功备份在 ${health.ageDays} 天前，请打开设置检查备份状态。`;
      options.onStale?.(body);
    } catch (error) {
      console.error('[backup] 超期检查失败：', error);
    }
  };

  const tick = async (): Promise<void> => {
    if (stopped) return;
    const attemptDate = localDateKey(now());
    try {
      const outcome = await options.service.runDailyBackup(attemptDate);
      if (outcome === 'busy') {
        // 备份/校验进行中：稍后重试，不做超期检查，避免误报「从未备份」
        retries = 0;
        retryDay = null;
        schedule(BUSY_RETRY_MS);
        return;
      }
      retries = 0;
      retryDay = null;
      await checkStale();
      scheduleNextMidnight();
    } catch (error) {
      if (stopped) return;
      console.error('[backup] 每日自动备份失败：', error);
      const today = localDateKey(now());
      // 跨天后重置退避序列，新的一天重新从 15 分钟档开始
      if (retryDay !== null && retryDay !== today) {
        retries = 0;
        retryDay = null;
      }
      const delay = retryDelayMs(retries);
      if (delay !== null && today === attemptDate) {
        retryDay = today;
        retries += 1;
        schedule(delay);
        return;
      }
      retries = 0;
      retryDay = null;
      // 失败已由 onFailure 通知，不再叠加超期提醒
      options.onFailure?.(error);
      scheduleNextMidnight();
    }
  };

  void (async () => {
    const { settings, status } = await options.service.health();
    const envDelay = Number(process.env.WORKBENCH_BACKUP_AUTO_DELAY_MS);
    const override =
      options.delayMs !== undefined
        ? options.delayMs
        : Number.isFinite(envDelay)
          ? envDelay
          : undefined;
    const delay = initialAutoDelayMs(settings, status, now(), override);
    schedule(Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_DELAY_MS);
  })().catch((error: unknown) => {
    console.error('[backup] 初始化自动备份调度失败：', error);
    schedule(DEFAULT_DELAY_MS);
  });

  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
