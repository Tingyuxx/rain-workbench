import fs from 'node:fs/promises';
import path from 'node:path';
import type { SqliteDatabase } from '@workbench/storage';
import {
  assetUrl,
  type AssetRow,
  type MediaUsageNote,
} from './media-format';

/**
 * 一次扫描笔记目录，统计一批媒体各自被哪些笔记引用。
 */
export async function collectUsage(
  db: SqliteDatabase,
  notesDir: string,
  ids: string[],
): Promise<Map<string, MediaUsageNote[]>> {
  const statement = db.prepare('SELECT * FROM assets WHERE id = ? LIMIT 1');
  const targets: Array<{ id: string; urls: string[] }> = [];
  for (const id of new Set(ids)) {
    const row = statement.get(id) as AssetRow | undefined;
    if (!row) continue;
    const url = assetUrl(row.relative_path);
    const urls = [url];
    try {
      urls.push(decodeURIComponent(url));
    } catch {
      // 非法编码时忽略解码变体
    }
    targets.push({ id, urls });
  }

  const result = new Map<string, MediaUsageNote[]>(
    targets.map((target) => [target.id, []]),
  );
  if (targets.length === 0) return result;

  const entries = await fs
    .readdir(notesDir, { withFileTypes: true })
    .catch(() => []);
  const files = entries.filter(
    (entry) => entry.isFile() && entry.name.endsWith('.md'),
  );
  // 分块读取笔记正文，匹配后即释放，避免大库一次性占用内存
  const CHUNK_SIZE = 32;
  for (let start = 0; start < files.length; start += CHUNK_SIZE) {
    const chunk = files.slice(start, start + CHUNK_SIZE);
    const contents = await Promise.all(
      chunk.map((entry) =>
        fs.readFile(path.join(notesDir, entry.name), 'utf8').catch(() => null),
      ),
    );

    chunk.forEach((entry, index) => {
      const content = contents[index];
      if (content === null) return;
      const titleMatch = content.match(/^title:\s*(.+?)\s*$/m);
      const title = titleMatch
        ? titleMatch[1].replace(/^['"]|['"]$/g, '').trim()
        : '未命名笔记';
      const note: MediaUsageNote = { id: entry.name.slice(0, -3), title };
      for (const target of targets) {
        if (target.urls.some((candidate) => content.includes(candidate))) {
          result.get(target.id)?.push(note);
        }
      }
    });
  }

  return result;
}

export async function collectUsageForAsset(
  db: SqliteDatabase,
  notesDir: string,
  id: string,
): Promise<MediaUsageNote[]> {
  const result = await collectUsage(db, notesDir, [id]);
  return result.get(id) ?? [];
}
