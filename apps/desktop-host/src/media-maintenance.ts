import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveWithin, type SqliteDatabase } from '@workbench/storage';
import type { AssetRow, MediaUsageNote } from './media-format';

const MANAGED_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export interface MaintenanceContext {
  db: SqliteDatabase;
  root: string;
}

export function runInTransaction<T>(db: SqliteDatabase, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 保留原始错误
    }
    throw error;
  }
}

function deleteRows(ctx: MaintenanceContext, ids: string[]): void {
  const { db } = ctx;
  runInTransaction(db, () => {
    const remove = db.prepare('DELETE FROM assets WHERE id = ?');
    for (const id of ids) remove.run(id);
  });
}

async function removeAssetFile(
  ctx: MaintenanceContext,
  row: AssetRow,
): Promise<void> {
  // 逐个删除文件并各自兜底，单个文件占用不应阻断另一个的清理
  for (const relative of [row.relative_path, row.thumb_path]) {
    if (!relative) continue;
    const file = resolveWithin(ctx.root, relative);
    if (!file) {
      console.warn(`[media-store] 跳过非法文件路径 ${relative}`);
      continue;
    }
    await fs.rm(file, { force: true }).catch((error) => {
      console.warn(`[media-store] 删除文件失败 ${relative}:`, error);
    });
  }
}

export async function deleteAsset(
  ctx: MaintenanceContext,
  usage: (id: string) => Promise<MediaUsageNote[]>,
  id: string,
  force = false,
  skipUsageCheck = false,
): Promise<void> {
  const { db } = ctx;
  const row = db
    .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
    .get(id) as AssetRow | undefined;
  if (!row) return;

  if (!skipUsageCheck) {
    const used = await usage(id);
    if (used.length > 0 && !force) {
      throw new Error(`媒体正被 ${used.length} 篇笔记引用，不能直接删除`);
    }
  }

  deleteRows(ctx, [id]);
  await removeAssetFile(ctx, row);
}

/**
 * 批量删除：数据库行在一个事务里删除，文件随后并行清理。
 * 调用方负责先完成引用检查。
 */
export async function deleteAssets(
  ctx: MaintenanceContext,
  ids: string[],
): Promise<number> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return 0;
  const { db } = ctx;
  const rows: AssetRow[] = [];
  for (const id of unique) {
    const row = db
      .prepare('SELECT * FROM assets WHERE id = ? LIMIT 1')
      .get(id) as AssetRow | undefined;
    if (row) rows.push(row);
  }
  if (rows.length === 0) return 0;

  deleteRows(ctx, rows.map((row) => row.id));
  await Promise.all(rows.map((row) => removeAssetFile(ctx, row)));
  return rows.length;
}

/**
 * 磁盘与数据库对账：删除文件已丢失的行、清掉不再被引用的托管文件。
 * 只处理本应用生成的 UUID 命名文件，避免误删用户手工放入的内容。
 */
export async function reconcileAssets(
  ctx: MaintenanceContext,
): Promise<{ removedRows: number; removedFiles: number }> {
  const { db, root } = ctx;
  const rows = db
    .prepare('SELECT * FROM assets')
    .all() as unknown as AssetRow[];
  const alive: AssetRow[] = [];
  const missing: AssetRow[] = [];

  for (const row of rows) {
    const file = resolveWithin(root, row.relative_path);
    if (!file) {
      missing.push(row);
      continue;
    }
    try {
      const stat = await fs.stat(file);
      if (stat.isFile()) alive.push(row);
      else missing.push(row);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        missing.push(row);
      } else {
        alive.push(row);
      }
    }
  }

  if (missing.length > 0) {
    deleteRows(ctx, missing.map((row) => row.id));
  }

  const known = new Set<string>();
  for (const row of alive) {
    known.add(row.relative_path);
    if (row.thumb_path) known.add(row.thumb_path);
  }
  let removedFiles = 0;
  for (const folder of ['images', 'videos', 'thumbs']) {
    removedFiles += await pruneFolder(root, path.join(root, folder), known);
  }
  return { removedRows: missing.length, removedFiles };
}

async function pruneFolder(
  root: string,
  folder: string,
  known: Set<string>,
): Promise<number> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`[media-store] 读取目录失败 ${folder}:`, error);
    }
    return 0;
  }

  let removed = 0;
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      removed += await pruneFolder(root, full, known);
      continue;
    }
    if (!entry.isFile()) continue;
    const relative = path.relative(root, full);
    if (known.has(relative)) continue;
    if (!MANAGED_FILE_PATTERN.test(entry.name)) continue;
    await fs.rm(full, { force: true }).catch(() => {});
    removed += 1;
  }
  return removed;
}
