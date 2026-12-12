import type { SqliteDatabase } from '@workbench/storage';

export interface FinanceSuggestions {
  tags: string[];
  notes: string[];
}

/** trim、去空、去重、单笔最多 10 个，每个 ≤20 字。 */
export function normalizeTags(tags: string[]): string[] {
  const result: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().slice(0, 20);
    if (!tag || result.includes(tag)) continue;
    result.push(tag);
    if (result.length >= 10) break;
  }
  return result;
}

/** 按交易 id 批量取标签，避免 JOIN postings 造成行扇出。 */
export function loadTagsFor(
  db: SqliteDatabase,
  transactionIds: string[],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (transactionIds.length === 0) return result;
  const placeholders = transactionIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT transaction_id, tag FROM transaction_tags
       WHERE transaction_id IN (${placeholders})
       ORDER BY tag`,
    )
    .all(...transactionIds) as unknown as Array<{
    transaction_id: string;
    tag: string;
  }>;
  for (const row of rows) {
    const list = result.get(row.transaction_id);
    if (list) list.push(row.tag);
    else result.set(row.transaction_id, [row.tag]);
  }
  return result;
}

/** 最近 200 条未删除交易里的去重标签与高频备注，供记账建议。 */
export function listSuggestions(db: SqliteDatabase): FinanceSuggestions {
  const rows = db
    .prepare(
      `SELECT id, note FROM transactions
       WHERE deleted_at IS NULL
       ORDER BY date DESC, created_at DESC
       LIMIT 200`,
    )
    .all() as unknown as Array<{ id: string; note: string }>;
  if (rows.length === 0) return { tags: [], notes: [] };

  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const tagRows = db
    .prepare(
      `SELECT DISTINCT tag FROM transaction_tags
       WHERE transaction_id IN (${placeholders})
       ORDER BY tag`,
    )
    .all(...ids) as unknown as Array<{ tag: string }>;

  const noteCounts = new Map<string, number>();
  for (const row of rows) {
    const note = row.note.trim();
    if (!note) continue;
    noteCounts.set(note, (noteCounts.get(note) ?? 0) + 1);
  }
  const notes = [...noteCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([note]) => note);

  return { tags: tagRows.map((row) => row.tag), notes };
}
