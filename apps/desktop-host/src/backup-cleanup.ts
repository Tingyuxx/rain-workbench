import fsp from 'node:fs/promises';
import path from 'node:path';

interface ManifestBrief {
  format?: number;
  kind?: string;
  createdAt?: string;
}

export interface AutoRetention {
  daily: number;
  weekly: number;
  monthly: number;
}

export interface AutoEntry {
  dir: string;
  createdAt: number;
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

function weekKey(ms: number): string {
  const date = new Date(ms);
  const offset = (date.getDay() + 6) % 7; // 周一为一周起点
  const monday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - offset,
  );
  return `${monday.getFullYear()}-${monday.getMonth() + 1}-${monday.getDate()}`;
}

function monthKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth() + 1}`;
}

/**
 * GFS 保留选择：最近 daily 份 + 每周最新 1 份（最近 weekly 周）+ 每月最新 1 份
 * （最近 monthly 月）。autos 必须按 createdAt 降序。manual 不在此列。
 */
export function selectAutoKeep(
  autos: AutoEntry[],
  retention: AutoRetention,
): Set<string> {
  const keep = new Set<string>();
  const daily = Math.max(0, retention.daily);
  const weekly = Math.max(0, retention.weekly);
  const monthly = Math.max(0, retention.monthly);

  for (const entry of autos.slice(0, daily)) keep.add(entry.dir);

  const weeks = new Map<string, string>();
  for (const entry of autos) {
    const key = weekKey(entry.createdAt);
    if (!weeks.has(key)) weeks.set(key, entry.dir);
  }
  let count = 0;
  for (const dir of weeks.values()) {
    if (count >= weekly) break;
    keep.add(dir);
    count += 1;
  }

  const months = new Map<string, string>();
  for (const entry of autos) {
    const key = monthKey(entry.createdAt);
    if (!months.has(key)) months.set(key, entry.dir);
  }
  count = 0;
  for (const dir of months.values()) {
    if (count >= monthly) break;
    keep.add(dir);
    count += 1;
  }

  return keep;
}

/** 按 GFS 策略清理 auto 旧备份；manual 永不删除。 */
export async function cleanupAutoBackups(
  targetDir: string,
  retention: AutoRetention,
): Promise<string[]> {
  const items = await fsp.readdir(targetDir, { withFileTypes: true });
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
          createdAt: new Date(manifest.createdAt ?? 0).getTime(),
        });
      }
    } catch {
      // 无 manifest 或损坏的目录不参与自动保留清理，避免误删
    }
  }

  autos.sort((a, b) => b.createdAt - a.createdAt);
  const keep = selectAutoKeep(autos, retention);
  const removed: string[] = [];
  for (const entry of autos) {
    if (keep.has(entry.dir)) continue;
    await fsp.rm(entry.dir, { recursive: true, force: true });
    removed.push(entry.dir);
  }
  return removed;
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
