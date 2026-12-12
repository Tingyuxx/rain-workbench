import fsp from 'node:fs/promises';
import path from 'node:path';
import { retentionTimestamp } from '@workbench/shared/backup/retention';
import { TRASH_DIR } from './backup-cleanup';

/** 预检额外余量：给 manifest、数据库临时文件与文件系统留出缓冲。 */
export const SPACE_MARGIN_BYTES = 64 * 1024 * 1024;

export type FreeBytesProbe = () => Promise<number | null>;

export interface SpaceResult {
  /** 为腾空间而永久删除的自动备份目录 */
  evicted: string[];
  /** 是否清空了隔离区 */
  purgedTrash: boolean;
}

interface AutoCandidate {
  dir: string;
  createdAt: number;
}

/** 读取目标盘可用字节；statfs 不可用或返回非正值时返回 null（跳过预检）。 */
export async function freeBytesOf(dir: string): Promise<number | null> {
  try {
    const stats = (await fsp.statfs(dir)) as {
      bavail?: number | bigint;
      bsize?: number | bigint;
    };
    const available = Number(stats.bavail ?? 0) * Number(stats.bsize ?? 0);
    return Number.isFinite(available) && available > 0 ? available : null;
  } catch {
    return null;
  }
}

async function listAutoCandidates(
  targetDir: string,
  now: Date,
): Promise<AutoCandidate[]> {
  let items;
  try {
    items = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const candidates: AutoCandidate[] = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    const dir = path.join(targetDir, item.name);
    try {
      const raw = await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8');
      const manifest = JSON.parse(raw) as {
        format?: number;
        kind?: string;
        createdAt?: string;
      };
      if (manifest.format !== 1 || manifest.kind !== 'auto') continue;
      candidates.push({
        dir,
        createdAt: retentionTimestamp(manifest.createdAt, item.name, now),
      });
    } catch {
      // 无 manifest 或损坏的目录不参与空间淘汰，避免误删
    }
  }
  candidates.sort((a, b) => a.createdAt - b.createdAt);
  return candidates;
}

function shortfallMessage(needed: number, available: number, evicted: number): string {
  const mb = (bytes: number): number => Math.floor(bytes / 1024 / 1024);
  return (
    `磁盘空间不足：需要约 ${mb(needed)} MB，可用约 ${mb(available)} MB；` +
    `已清理 ${evicted} 份最旧自动备份仍不足，请更换备份目录或手动清理`
  );
}

/**
 * 确保目标盘有足够空间：先清隔离区，再按最旧优先永久删除自动备份
 * （始终保留最新一份自动备份与全部手动备份），仍不足则抛错。
 */
export async function ensureSpace(
  targetDir: string,
  neededBytes: number,
  options: {
    probe?: FreeBytesProbe;
    /** 不得淘汰的目录（例如本次硬链接复用的来源） */
    protectDirs?: string[];
    now?: Date;
  } = {},
): Promise<SpaceResult> {
  const now = options.now ?? new Date();
  const probe = options.probe ?? (() => freeBytesOf(targetDir));
  const needed = neededBytes + SPACE_MARGIN_BYTES;
  const initial = await probe();
  if (initial === null || initial >= needed) {
    return { evicted: [], purgedTrash: false };
  }

  let purgedTrash = false;
  const trashDir = path.join(targetDir, TRASH_DIR);
  if (await fsp.access(trashDir).then(() => true, () => false)) {
    await fsp.rm(trashDir, { recursive: true, force: true }).catch(() => {});
    purgedTrash = true;
  }

  let available = await probe();
  if (available === null || available >= needed) {
    return { evicted: [], purgedTrash };
  }

  const candidates = await listAutoCandidates(targetDir, now);
  const protectedDirs = new Set(
    (options.protectDirs ?? []).map((dir) => path.resolve(dir)),
  );
  const newest = candidates[candidates.length - 1];
  if (newest) protectedDirs.add(newest.dir);

  const evicted: string[] = [];
  for (const candidate of candidates) {
    if (protectedDirs.has(candidate.dir)) continue;
    const removed = await fsp
      .rm(candidate.dir, { recursive: true, force: true })
      .then(() => true, () => false);
    if (removed) evicted.push(candidate.dir);
    available = await probe();
    if (available === null || available >= needed) break;
  }

  if (available !== null && available < needed) {
    throw new Error(shortfallMessage(needed, available, evicted.length));
  }
  return { evicted, purgedTrash };
}
