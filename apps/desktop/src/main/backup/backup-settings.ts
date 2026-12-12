import fs from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeBackupSettings,
  normalizeBackupStatus,
  type BackupSettings,
  type BackupStatus,
} from '@workbench/shared/backup/backup';

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(temp, file);
}

/**
 * 备份设置与状态的唯一写入方。读取失败回退默认值；写入串行并原子替换。
 * 文件位于 profile/data/backup/，已纳入备份排除列表。
 */
export class BackupSettingsStore {
  private readonly settingsFile: string;
  private readonly statusFile: string;
  private settingsChain: Promise<void> = Promise.resolve();
  private statusChain: Promise<void> = Promise.resolve();

  constructor(
    profileDir: string,
    private readonly defaultTargetDir: string,
  ) {
    const dir = path.join(profileDir, 'data', 'backup');
    this.settingsFile = path.join(dir, 'settings.json');
    this.statusFile = path.join(dir, 'status.json');
  }

  async loadSettings(): Promise<BackupSettings> {
    try {
      const raw = await fs.readFile(this.settingsFile, 'utf8');
      return normalizeBackupSettings(JSON.parse(raw), this.defaultTargetDir);
    } catch {
      return normalizeBackupSettings({}, this.defaultTargetDir);
    }
  }

  saveSettings(settings: BackupSettings): Promise<void> {
    const next = this.settingsChain
      .catch(() => {})
      .then(() => writeJsonAtomic(this.settingsFile, settings));
    this.settingsChain = next;
    return next;
  }

  async loadStatus(): Promise<BackupStatus> {
    try {
      const raw = await fs.readFile(this.statusFile, 'utf8');
      return normalizeBackupStatus(JSON.parse(raw));
    } catch {
      return normalizeBackupStatus({});
    }
  }

  saveStatus(status: BackupStatus): Promise<void> {
    const next = this.statusChain
      .catch(() => {})
      .then(() => writeJsonAtomic(this.statusFile, status));
    this.statusChain = next;
    return next;
  }
}
