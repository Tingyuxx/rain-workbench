import path from 'node:path';
import { Notification, type BrowserWindow } from 'electron';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import type { BackupProgress } from '@workbench/shared/backup/backup';
import { BackupService } from './backup-service';
import { registerBackupIpc } from './backup-ipc';
import { startBackupScheduler } from './backup-schedule';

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
  return service;
}
