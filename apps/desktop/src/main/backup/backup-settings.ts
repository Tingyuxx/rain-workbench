import fs from 'node:fs/promises';
import path from 'node:path';
import {
  normalizeBackupSettings,
  normalizeBackupStatus,
  type BackupRun,
  type BackupSettings,
  type BackupStatus,
} from '@workbench/shared/backup/backup';

const MAX_RUNS = 20;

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
  private readonly runsFile: string;
  private settingsChain: Promise<void> = Promise.resolve();
  private statusChain: Promise<void> = Promise.resolve();
  private runsChain: Promise<void> = Promise.resolve();

  constructor(
    profileDir: string,
    private readonly defaultTargetDir: string,
  ) {
    const dir = path.join(profileDir, 'data', 'backup');
    this.settingsFile = path.join(dir, 'settings.json');
    this.statusFile = path.join(dir, 'status.json');
    this.runsFile = path.join(dir, 'runs.json');
  }

  async loadSettings(): Promise<BackupSettings> {
    try {
      const raw = await fs.readFile(this.settingsFile, 'utf8');
      return normalizeBackupSettings(JSON.parse(raw), this.defaultTargetDir);
    } catch {
      return normalizeBackupSettings({}, this.defaultTargetDir);
    }
  }

  /** 在串行队列内读取最新值再合并，避免旧快照覆盖并发写入。 */
  mutateSettings(
    mutate: (current: BackupSettings) => BackupSettings,
  ): Promise<void> {
    const next = this.settingsChain
      .catch(() => {})
      .then(async () => {
        const current = await this.loadSettings();
        await writeJsonAtomic(this.settingsFile, mutate(current));
      });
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

  /** 在串行队列内读取最新值再合并，避免旧快照覆盖并发写入。 */
  mutateStatus(mutate: (current: BackupStatus) => BackupStatus): Promise<void> {
    const next = this.statusChain
      .catch(() => {})
      .then(async () => {
        const current = await this.loadStatus();
        await writeJsonAtomic(this.statusFile, mutate(current));
      });
    this.statusChain = next;
    return next;
  }

  async loadRuns(): Promise<BackupRun[]> {
    try {
      const raw = await fs.readFile(this.runsFile, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(isBackupRun).slice(0, MAX_RUNS);
    } catch {
      return [];
    }
  }

  /** 追加一条运行记录，保留最近 MAX_RUNS 条。 */
  appendRun(run: BackupRun): Promise<void> {
    const next = this.runsChain
      .catch(() => {})
      .then(async () => {
        const runs = await this.loadRuns();
        await writeJsonAtomic(this.runsFile, [run, ...runs].slice(0, MAX_RUNS));
      });
    this.runsChain = next;
    return next;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isBackupRun(value: unknown): value is BackupRun {
  if (!value || typeof value !== 'object') return false;
  const run = value as Record<string, unknown>;
  if (
    (run.kind !== 'auto' && run.kind !== 'manual') ||
    typeof run.startedAt !== 'string' ||
    typeof run.finishedAt !== 'string' ||
    typeof run.ok !== 'boolean' ||
    !isFiniteNumber(run.durationMs) ||
    !isFiniteNumber(run.totalBytes)
  ) {
    return false;
  }
  for (const key of [
    'copiedBytes',
    'copiedFiles',
    'linkedBytes',
    'linkedFiles',
    'evicted',
    'quarantined',
  ] as const) {
    if (run[key] !== undefined && !isFiniteNumber(run[key])) return false;
  }
  return true;
}
