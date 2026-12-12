import fsp from 'node:fs/promises';
import path from 'node:path';

interface ManifestBrief {
  format?: number;
  kind?: string;
  createdAt?: string;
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

/** 只在 kind=auto 的旧备份中按时间保留最近 N 份；manual 永不删除。 */
export async function cleanupAutoBackups(
  targetDir: string,
  keep: number,
): Promise<string[]> {
  const items = await fsp.readdir(targetDir, { withFileTypes: true });
  const autos: Array<{ dir: string; createdAt: number }> = [];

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
  const removed: string[] = [];
  for (const entry of autos.slice(keep)) {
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
