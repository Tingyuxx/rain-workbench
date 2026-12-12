import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import { BackupService } from './backup-service';
import { registerBackupIpc } from './backup-ipc';
import { startBackupScheduler } from './backup-schedule';

export interface RegisterBackupOptions {
  profileDir: string;
  appVersion: string;
  callHost: (
    method: string,
    params?: unknown,
    timeoutMs?: number,
  ) => Promise<RpcResponse>;
  getWindow: () => BrowserWindow | null;
}

/** 默认备份根目录：profile 同级 backups；E2E 用环境变量隔离。 */
export function backupDefaultDir(profileDir: string): string {
  return (
    process.env.WORKBENCH_BACKUP_DIR ??
    path.join(path.dirname(profileDir), 'backups')
  );
}

export function registerBackup(options: RegisterBackupOptions): BackupService {
  const service = new BackupService({
    profileDir: options.profileDir,
    appVersion: options.appVersion,
    defaultTargetDir: backupDefaultDir(options.profileDir),
    callHost: options.callHost,
  });
  registerBackupIpc({ service, getWindow: options.getWindow });
  startBackupScheduler({ service });
  return service;
}
