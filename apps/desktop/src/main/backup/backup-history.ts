import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BackupRun,
  BackupSummary,
} from '@workbench/shared/backup/backup';
import {
  applyRunToHistory,
  emptyHistory,
  normalizeHistory,
  recordDrill,
  recordVerify,
  type BackupDrillEvent,
  type BackupHistoryFile,
  type BackupRunSummary,
  type BackupVerifyEvent,
} from '@workbench/shared/backup/dashboard';

function isEmptyHistory(history: BackupHistoryFile): boolean {
  return (
    history.totals.success === 0 &&
    history.totals.failure === 0 &&
    history.totals.cancelled === 0 &&
    history.days.length === 0 &&
    history.verifies.length === 0 &&
    history.drills.length === 0
  );
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(temp, file);
}

/** 备份成功/失败、校验与演练的长期聚合，写入串行。 */
export class BackupHistoryStore {
  private readonly file: string;
  private chain: Promise<void> = Promise.resolve();

  constructor(profileDir: string) {
    this.file = path.join(profileDir, 'data', 'backup', 'history.json');
  }

  async load(): Promise<BackupHistoryFile> {
    try {
      const raw = await fs.readFile(this.file, 'utf8');
      return normalizeHistory(JSON.parse(raw));
    } catch {
      return emptyHistory();
    }
  }

  private async save(history: BackupHistoryFile): Promise<void> {
    await writeJsonAtomic(this.file, history);
  }

  private mutate(
    mutate: (current: BackupHistoryFile) => BackupHistoryFile,
  ): Promise<BackupHistoryFile> {
    let result: BackupHistoryFile = emptyHistory();
    const next = this.chain
      .catch(() => {})
      .then(async () => {
        result = mutate(await this.load());
        await this.save(result);
      });
    this.chain = next.catch(() => {});
    return next.then(() => result);
  }

  recordRun(run: BackupRun): Promise<BackupHistoryFile> {
    const summary: BackupRunSummary = {
      startedAt: run.startedAt,
      ok: run.ok,
      cancelled: run.cancelled,
      totalBytes: run.totalBytes,
      linkedBytes: run.linkedBytes,
    };
    return this.mutate((history) => applyRunToHistory(history, summary));
  }

  recordVerify(event: BackupVerifyEvent): Promise<BackupHistoryFile> {
    return this.mutate((history) => recordVerify(history, event));
  }

  recordDrill(event: BackupDrillEvent): Promise<BackupHistoryFile> {
    return this.mutate((history) => recordDrill(history, event));
  }

  /**
   * 首次使用（history.json 不存在或损坏）时，从现存备份与最近运行记录回填：
   * 成功来自备份列表，失败/取消来自 runs；更早的失败无法追溯。
   * 存在性判断与回填都在串行链内完成，避免并发调用重复累计。
   */
  async loadOrSeed(
    backups: BackupSummary[],
    runs: BackupRun[],
  ): Promise<BackupHistoryFile> {
    let result: BackupHistoryFile = emptyHistory();
    const next = this.chain
      .catch(() => {})
      .then(async () => {
        const exists = await fs
          .access(this.file)
          .then(() => true)
          .catch(() => false);
        const current = exists ? await this.load() : emptyHistory();
        if (exists && !isEmptyHistory(current)) {
          result = current;
          return;
        }

        let seeded = current;
        const ordered = [...backups].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
        for (const backup of ordered) {
          seeded = applyRunToHistory(seeded, {
            startedAt: backup.createdAt,
            ok: true,
            totalBytes: backup.totalBytes,
            linkedBytes: backup.linkedBytes,
          });
        }
        for (const run of [...runs].reverse()) {
          if (run.ok) continue;
          seeded = applyRunToHistory(seeded, {
            startedAt: run.startedAt,
            ok: false,
            cancelled: run.cancelled,
            totalBytes: 0,
          });
        }
        await this.save(seeded);
        result = seeded;
      });
    this.chain = next.catch(() => {});
    return next.then(() => result);
  }
}

/** 读取目标盘可用字节；statfs 不可用或返回非正值时返回 null。 */
export async function freeBytesOf(dir: string): Promise<number | null> {
  try {
    const stats = (await fs.statfs(dir)) as {
      bavail?: number | bigint;
      bsize?: number | bigint;
    };
    const available = Number(stats.bavail ?? 0) * Number(stats.bsize ?? 0);
    return Number.isFinite(available) && available > 0 ? available : null;
  } catch {
    return null;
  }
}
