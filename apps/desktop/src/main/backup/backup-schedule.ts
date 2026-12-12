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
  /** 启动后延迟毫秒；默认读环境变量 WORKBENCH_BACKUP_AUTO_DELAY_MS。 */
  delayMs?: number;
  now?: () => Date;
}

/**
 * 启动后延迟执行一次每日自动备份。当天已备份/已关闭会跳过。
 * 定时器 unref，不阻止应用退出。
 */
export function startBackupScheduler(options: BackupSchedulerOptions): {
  stop: () => void;
} {
  const envDelay = Number(process.env.WORKBENCH_BACKUP_AUTO_DELAY_MS);
  const requested = options.delayMs ?? envDelay;
  const delay =
    Number.isFinite(requested) && requested >= 0
      ? requested
      : DEFAULT_DELAY_MS;
  const now = options.now ?? (() => new Date());

  const timer = setTimeout(() => {
    void options.service
      .runDailyBackup(localDateKey(now()))
      .catch((error: unknown) => {
        console.error('[backup] 每日自动备份失败：', error);
      });
  }, delay);
  timer.unref?.();

  return { stop: () => clearTimeout(timer) };
}
