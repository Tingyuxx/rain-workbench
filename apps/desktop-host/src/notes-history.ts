import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { resolveWithin } from '@workbench/storage';
import { isNoteId } from './notes-format';

export interface HistorySnapshot {
  id: string;
  savedAt: string;
  size: number;
}

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_SNAPSHOTS = 200;
const snapshotPattern = /^\d{1,16}$/;

export const historySchema = z.object({
  action: z.enum(['list', 'read', 'restore']),
  id: z.string().min(1).max(64),
  snapshot: z.string().max(32).optional(),
});

export type HistoryInput = z.infer<typeof historySchema>;

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

interface HistoryOptions {
  intervalMs?: number;
  retentionMs?: number;
  maxSnapshots?: number;
  now?: () => number;
}

/**
 * 本地文件快照，对齐 Obsidian File recovery：
 * 默认最多每 5 分钟一份、保留 7 天，另加每笔记 200 份上限。
 */
export class NoteHistory {
  private readonly root: string;
  private readonly intervalMs: number;
  private readonly retentionMs: number;
  private readonly maxSnapshots: number;
  private readonly now: () => number;

  constructor(root: string, options: HistoryOptions = {}) {
    this.root = root;
    this.intervalMs =
      options.intervalMs ??
      envNumber('WORKBENCH_HISTORY_INTERVAL_MS', DEFAULT_INTERVAL_MS);
    this.retentionMs =
      options.retentionMs ??
      envNumber('WORKBENCH_HISTORY_RETENTION_MS', DEFAULT_RETENTION_MS);
    this.maxSnapshots = options.maxSnapshots ?? DEFAULT_MAX_SNAPSHOTS;
    this.now = options.now ?? Date.now;
  }

  private dirFor(noteId: string): string {
    if (!isNoteId(noteId)) throw new Error('无效的笔记 id');
    return path.join(this.root, noteId);
  }

  private fileFor(noteId: string, snapshot: string): string {
    if (!snapshotPattern.test(snapshot)) {
      throw new Error('无效的快照 id');
    }
    const file = resolveWithin(this.dirFor(noteId), `${snapshot}.md`);
    if (!file) throw new Error('无效的快照路径');
    return file;
  }

  private async snapshotIds(noteId: string): Promise<string[]> {
    const entries = await fs
      .readdir(this.dirFor(noteId))
      .catch(() => [] as string[]);
    return entries
      .filter((name) => name.endsWith('.md'))
      .map((name) => name.slice(0, -3))
      .filter((id) => snapshotPattern.test(id))
      .sort((a, b) => Number(a) - Number(b));
  }

  async list(noteId: string): Promise<HistorySnapshot[]> {
    await this.prune(noteId);
    const dir = this.dirFor(noteId);
    const ids = await this.snapshotIds(noteId);
    const snapshots: HistorySnapshot[] = [];
    for (const id of ids) {
      try {
        const stat = await fs.stat(path.join(dir, `${id}.md`));
        snapshots.push({
          id,
          savedAt: new Date(Number(id)).toISOString(),
          size: stat.size,
        });
      } catch {
        // 并发清理时文件可能已不存在
      }
    }
    return snapshots.reverse();
  }

  async read(noteId: string, snapshot: string): Promise<string> {
    return fs.readFile(this.fileFor(noteId, snapshot), 'utf8');
  }

  async removeNote(noteId: string): Promise<void> {
    await fs.rm(this.dirFor(noteId), { recursive: true, force: true });
  }

  async maybeSnapshot(noteId: string, content: string): Promise<void> {
    if (this.intervalMs > 0) {
      const ids = await this.snapshotIds(noteId);
      const latest = ids.at(-1);
      const now = this.now();
      // 时钟回拨（now < latest）时直接补一份，避免永远不再写入
      if (
        latest &&
        now >= Number(latest) &&
        now - Number(latest) < this.intervalMs
      ) {
        return;
      }
    }
    await this.write(noteId, content);
  }

  async forceSnapshot(noteId: string, content: string): Promise<void> {
    await this.write(noteId, content);
  }

  private async write(noteId: string, content: string): Promise<void> {
    const dir = this.dirFor(noteId);
    await fs.mkdir(dir, { recursive: true });
    let stamp = this.now();
    // 同一毫秒内多次保存时顺延，保证 id 唯一
    while (true) {
      const file = path.join(dir, `${stamp}.md`);
      try {
        await fs.writeFile(file, content, { flag: 'wx' });
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        stamp += 1;
      }
    }
    await this.prune(noteId);
  }

  private async prune(noteId: string): Promise<void> {
    const dir = this.dirFor(noteId);
    const ids = await this.snapshotIds(noteId);
    if (ids.length === 0) return;

    const cutoff = this.now() - this.retentionMs;
    const expired = ids.filter((id) => Number(id) < cutoff);
    const keep = ids.filter((id) => Number(id) >= cutoff);
    const overflow = keep.slice(0, Math.max(0, keep.length - this.maxSnapshots));
    const remove = [...expired, ...overflow];

    await Promise.all(
      remove.map((id) =>
        fs.rm(path.join(dir, `${id}.md`), { force: true }).catch(() => {}),
      ),
    );
  }
}
