import path from 'node:path';
import { Notification, type BrowserWindow } from 'electron';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import type { BackupProgress } from '@workbench/shared/backup/backup';
import { isDrillDue } from '@workbench/shared/backup/health';
import { BackupService } from './backup-service';
import { registerBackupIpc } from './backup-ipc';
import { startBackupScheduler } from './backup-schedule';

/** 启动后延迟检查恢复演练，避开启动备份高峰。 */
const DRILL_CHECK_DELAY_MS = 10 * 60_000;
/** 备份/校验进行中或还没有备份时，稍后再检查。 */
const DRILL_RETRY_MS = 30 * 60_000;

export interface RegisterBackupOptions {
  profileDir: string;
  appVersion: string;
  callHostStream: (
    method: string,
    params: unknown,
    opts: { timeoutMs?: number; onProgress?: (p: BackupProgress) => void },
  ) => { promise: Promise<RpcResponse>; cancel: () => void };
  getWindow: () => BrowserWindow | null;
}

/** 默认备份根目录：profile 同级 backups；E2E 用环境变量隔离。 */
export function backupDefaultDir(profileDir: string): string {
  return (
    process.env.WORKBENCH_BACKUP_DIR ??
    path.join(path.dirname(profileDir), 'backups')
  );
}

function notifyBackupFailure(error: unknown): void {
  if (process.env.WORKBENCH_E2E === '1') return;
  if (!Notification.isSupported()) return;
  const message = error instanceof Error ? error.message : String(error);
  try {
    new Notification({
      title: '自动备份失败',
      body: message.slice(0, 200),
    }).show();
  } catch {
    // 通知失败不影响主流程
  }
}

function notifyStale(body: string): void {
  if (process.env.WORKBENCH_E2E === '1') return;
  if (!Notification.isSupported()) return;
  try {
    new Notification({
      title: '备份已超期',
      body: body.slice(0, 200),
    }).show();
  } catch {
    // 通知失败不影响主流程
  }
}

function notifyDrillFailure(message: string): void {
  if (process.env.WORKBENCH_E2E === '1') return;
  if (!Notification.isSupported()) return;
  try {
    new Notification({
      title: '恢复演练失败',
      body: message.slice(0, 200),
    }).show();
  } catch {
    // 通知失败不影响主流程
  }
}

function scheduleDrillCheck(
  service: BackupService,
  delay = DRILL_CHECK_DELAY_MS,
): void {
  const timer = setTimeout(() => {
    void (async () => {
      const { settings, status } = await service.health();
      if (!settings.drillEnabled) return;
      if (
        !isDrillDue(
          status.lastDrillAt,
          settings.drillIntervalDays,
          new Date(),
          status.lastDrillOk,
        )
      ) {
        return;
      }
      // 备份/校验进行中或还没有备份：稍后再试，不当作演练失败
      if (!(await service.maintenance.drillReady())) {
        scheduleDrillCheck(service, DRILL_RETRY_MS);
        return;
      }
      const result = await service.maintenance.runDrill();
      if (!result.ok) notifyDrillFailure(result.error ?? '未知错误');
    })().catch((error: unknown) => {
      console.error('[backup] 恢复演练未执行：', error);
      scheduleDrillCheck(service, DRILL_RETRY_MS);
    });
  }, delay);
  timer.unref?.();
}

export function registerBackup(options: RegisterBackupOptions): BackupService {
  const service = new BackupService({
    profileDir: options.profileDir,
    appVersion: options.appVersion,
    defaultTargetDir: backupDefaultDir(options.profileDir),
    callHostStream: options.callHostStream,
  });
  registerBackupIpc({ service, getWindow: options.getWindow });
  startBackupScheduler({
    service,
    onFailure: notifyBackupFailure,
    onStale: notifyStale,
  });
  scheduleDrillCheck(service);
  return service;
}
