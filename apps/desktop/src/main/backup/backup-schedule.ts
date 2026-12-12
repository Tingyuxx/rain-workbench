import type { BackupService } from './backup-service';

const DEFAULT_DELAY_MS = 30_000;

export function localDateKey(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface BackupSchedulerOptions {
  service: BackupService;
  /** 启动后延迟毫秒；优先级：本参数 > 环境变量 > settings.autoDelayMs。 */
  delayMs?: number;
  now?: () => Date;
  onFailure?: (error: unknown) => void;
}

/**
 * 启动后延迟执行一次每日自动备份。当天已备份/已关闭会跳过。
 * 定时器 unref，不阻止应用退出。
 */
export function startBackupScheduler(options: BackupSchedulerOptions): {
  stop: () => void;
} {
  const now = options.now ?? (() => new Date());
  const envDelay = Number(process.env.WORKBENCH_BACKUP_AUTO_DELAY_MS);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  void (async () => {
    let delay = options.delayMs;
    if (delay === undefined) {
      delay = Number.isFinite(envDelay)
        ? envDelay
        : await options.service.autoDelayMs();
    }
    if (stopped) return;
    const safe =
      Number.isFinite(delay) && delay >= 0 ? delay : DEFAULT_DELAY_MS;

    timer = setTimeout(() => {
      void options.service
        .runDailyBackup(localDateKey(now()))
        .catch((error: unknown) => {
          console.error('[backup] 每日自动备份失败：', error);
          options.onFailure?.(error);
        });
    }, safe);
    timer.unref?.();
  })();

  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
