import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BACKUP_TRASH_DIR,
  type BackupView,
} from '@workbench/shared/backup/backup';
import { listBackupSummaries } from './backup-list';
import type { BackupSettingsStore } from './backup-settings';

export interface BackupViewOptions {
  defaultTargetDir: string;
  appVersion: string;
}

/** 组装设置页需要的完整视图：设置、状态、备份列表、运行记录与占用。 */
export async function buildBackupView(
  store: BackupSettingsStore,
  options: BackupViewOptions,
): Promise<BackupView> {
  const [settings, status, runs] = await Promise.all([
    store.loadSettings(),
    store.loadStatus(),
    store.loadRuns(),
  ]);
  const backups = await listBackupSummaries(settings.targetDir);
  const trashCount = await fs
    .readdir(path.join(settings.targetDir, BACKUP_TRASH_DIR))
    .then((items) => items.length)
    .catch(() => 0);

  return {
    settings,
    status,
    defaultTargetDir: options.defaultTargetDir,
    currentAppVersion: options.appVersion,
    backups,
    runs,
    storage: {
      backupCount: backups.length,
      logicalBytes: backups.reduce((sum, backup) => sum + backup.totalBytes, 0),
      linkedBytes: backups.reduce(
        (sum, backup) => sum + (backup.linkedBytes ?? 0),
        0,
      ),
      trashCount,
    },
  };
}
