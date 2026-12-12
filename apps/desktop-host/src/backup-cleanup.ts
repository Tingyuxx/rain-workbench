import fsp from 'node:fs/promises';
import path from 'node:path';
import {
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
