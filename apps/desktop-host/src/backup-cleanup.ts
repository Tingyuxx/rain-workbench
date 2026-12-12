import fsp from 'node:fs/promises';
import path from 'node:path';
import { BACKUP_TRASH_DIR } from '@workbench/shared/backup/backup';
import {
  retentionTimestamp,
  selectAutoKeep,
  type RetentionPolicy,
  type RetentionEntry,
} from '@workbench/shared/backup/retention';

interface ManifestBrief {
  format?: number;
  kind?: string;
  createdAt?: string;
}

export type AutoRetention = RetentionPolicy;

export type AutoEntry = RetentionEntry;

/** 过期备份的隔离目录（位于备份根目录下，不参与历史列表）。 */
export const TRASH_DIR = BACKUP_TRASH_DIR;
/** 隔离区保留期：超过 7 天的条目在下次成功备份后物理删除。 */
export const TRASH_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export interface CleanupResult {
  /** 本次移入隔离区的原目录路径 */
  removed: string[];
  /** 本次物理删除的隔离区条目数 */
  purged: number;
}

/** 删除 targetDir 下残留的进行中临时目录。 */
export async function cleanupStaleTemp(targetDir: string): Promise<void> {
  let items;
  try {
    items = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const item of items) {
    if (item.isDirectory() && item.name.startsWith('.workbench-tmp-')) {
      await fsp.rm(path.join(targetDir, item.name), {
        recursive: true,
        force: true,
      });
    }
  }
}

async function listAutoEntries(
  targetDir: string,
  now: Date,
): Promise<AutoEntry[]> {
  let items;
  try {
    items = await fsp.readdir(targetDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const autos: AutoEntry[] = [];
  for (const item of items) {
    if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
    const dir = path.join(targetDir, item.name);
    try {
      const raw = await fsp.readFile(path.join(dir, 'manifest.json'), 'utf8');
      const manifest = JSON.parse(raw) as ManifestBrief;
      if (manifest.format === 1 && manifest.kind === 'auto') {
        autos.push({
          dir,
          createdAt: retentionTimestamp(manifest.createdAt, item.name, now),
        });
      }
    } catch {
      // 无 manifest 或损坏的目录不参与自动保留清理，避免误删
    }
  }
  autos.sort((a, b) => b.createdAt - a.createdAt);
  return autos;
}

/** 物理删除隔离区中超过保留期的条目；返回删除数量。 */
export async function purgeTrash(
  targetDir: string,
  now = new Date(),
): Promise<number> {
  const trashDir = path.join(targetDir, TRASH_DIR);
  let items;
  try {
    items = await fsp.readdir(trashDir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let purged = 0;
  for (const item of items) {
    const full = path.join(trashDir, item.name);
    const stat = await fsp.stat(full).catch(() => null);
    if (!stat) continue;
    if (now.getTime() - stat.mtimeMs < TRASH_GRACE_MS) continue;
    const removed = await fsp
      .rm(full, { recursive: true, force: true })
      .then(() => true, () => false);
    if (removed) purged += 1;
  }
  return purged;
}

type QuarantineResult = 'ok' | 'untimed' | 'failed';

/** 手动删除：把指定备份移入隔离区；失败时抛错。 */
export async function quarantineBackup(
  targetDir: string,
  dir: string,
  now = new Date(),
): Promise<void> {
  const result = await quarantine(targetDir, dir, now);
  if (result === 'failed') throw new Error('无法把备份移入隔离区');
}

async function quarantine(
  targetDir: string,
  dir: string,
  now: Date,
): Promise<QuarantineResult> {
  const trashDir = path.join(targetDir, TRASH_DIR);
  try {
    await fsp.mkdir(trashDir, { recursive: true });
  } catch {
    return 'failed';
  }
  const base = path.basename(dir);
  let candidate = path.join(trashDir, `${base}-${now.getTime()}`);
  let suffix = 1;
  while (await fsp.access(candidate).then(() => true, () => false)) {
    suffix += 1;
    candidate = path.join(trashDir, `${base}-${now.getTime()}-${suffix}`);
  }
  try {
    await fsp.rename(dir, candidate);
  } catch {
    // 移入失败则保留原目录（宁可不删，不直接 rm）
    return 'failed';
  }
  // 隔离时间以移入时刻为准；设置失败时本轮跳过物理删除，避免误删
  const timed = await fsp
    .utimes(candidate, now, now)
    .then(() => true, () => false);
  return timed ? 'ok' : 'untimed';
}

/**
 * 按 GFS 策略清理 auto 旧备份：先进隔离区，超过 7 天再由下次成功备份物理删除。
 * manual 永不删除；createdAt 最新的一份 auto 始终保留（防御损坏日期）。
 */
export async function cleanupAutoBackups(
  targetDir: string,
  retention: AutoRetention,
  now = new Date(),
  protectDir?: string,
): Promise<CleanupResult> {
  const autos = await listAutoEntries(targetDir, now);
  const keep = selectAutoKeep(autos, retention);
  if (autos.length > 0) keep.add(autos[0].dir);
  if (protectDir) keep.add(path.resolve(protectDir));

  const removed: string[] = [];
  let allTimed = true;
  for (const entry of autos) {
    if (keep.has(entry.dir)) continue;
    const result = await quarantine(targetDir, entry.dir, now);
    if (result === 'failed') continue;
    if (result === 'untimed') allTimed = false;
    removed.push(entry.dir);
  }
  // 有隔离条目无法写入时间戳时跳过物理删除，避免宽限期失效
  const purged = allTimed ? await purgeTrash(targetDir, now) : 0;
  return { removed, purged };
}

export async function uniqueDir(
  targetDir: string,
  base: string,
): Promise<string> {
  let candidate = path.join(targetDir, base);
  let suffix = 1;
  for (;;) {
    try {
      await fsp.access(candidate);
      suffix += 1;
      candidate = path.join(targetDir, `${base}-${suffix}`);
    } catch {
      return candidate;
    }
  }
}
