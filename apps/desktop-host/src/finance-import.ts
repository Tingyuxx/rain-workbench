import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '@workbench/storage';

export interface ImportRow {
  date: string;
  payee: string;
  note: string;
  direction: 'income' | 'expense';
  amountMinor: number;
  categoryId: string;
  accountId: string;
  dedupeHash: string;
}

function runInTransaction<T>(db: SqliteDatabase, work: () => T): T {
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

export function createImportBatch(
  db: SqliteDatabase,
  source = 'csv',
): string {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO import_batches (id, source, imported_at, imported_count,
       skipped_count) VALUES (?, ?, ?, 0, 0)`,
  ).run(id, source, new Date().toISOString());
  return id;
}

export function finishImportBatch(
  db: SqliteDatabase,
  id: string,
  imported: number,
  skipped: number,
): void {
  db.prepare(
    'UPDATE import_batches SET imported_count = ?, skipped_count = ? WHERE id = ?',
  ).run(imported, skipped, id);
}

export function findExistingHashes(
  db: SqliteDatabase,
  hashes: string[],
): Set<string> {
  const found = new Set<string>();
  for (let offset = 0; offset < hashes.length; offset += 500) {
    const chunk = hashes.slice(offset, offset + 500);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT DISTINCT dedupe_hash FROM transactions
         WHERE deleted_at IS NULL AND dedupe_hash IN (${placeholders})`,
      )
      .all(...chunk) as unknown as { dedupe_hash: string }[];
    for (const row of rows) found.add(row.dedupe_hash);
  }
  return found;
}

function insertRows(
  db: SqliteDatabase,
  batchId: string,
  rows: ImportRow[],
): number {
  const now = new Date().toISOString();
  const insertTransaction = db.prepare(
    `INSERT INTO transactions (id, date, payee, note, import_batch_id,
       dedupe_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertPosting = db.prepare(
    `INSERT INTO postings (id, transaction_id, account_id, category_id,
       amount_minor, sort) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const row of rows) {
    const id = randomUUID();
    insertTransaction.run(
      id,
      row.date,
      row.payee,
      row.note,
      batchId,
      row.dedupeHash,
      now,
      now,
    );
    const signed =
      row.direction === 'expense' ? -row.amountMinor : row.amountMinor;
    insertPosting.run(randomUUID(), id, row.accountId, null, signed, 0);
    insertPosting.run(randomUUID(), id, null, row.categoryId, -signed, 1);
  }
  return rows.length;
}

export function insertImportedRows(
  db: SqliteDatabase,
  batchId: string,
  rows: ImportRow[],
): number {
  runInTransaction(db, () => {
    insertRows(db, batchId, rows);
  });
  return rows.length;
}

export interface ImportBatchResult {
  batchId: string;
  imported: number;
}

/** 创建批次、写入流水、收尾合并为一个事务，失败时不留下半截批次。 */
export function importBatch(
  db: SqliteDatabase,
  rows: ImportRow[],
  skipped: number,
  source = 'csv',
): ImportBatchResult {
  return runInTransaction(db, () => {
    const batchId = createImportBatch(db, source);
    const imported = insertRows(db, batchId, rows);
    finishImportBatch(db, batchId, imported, skipped);
    return { batchId, imported };
  });
}

export interface UndoImportResult {
  removed: number;
  remaining: number;
}

export function undoImport(
  db: SqliteDatabase,
  batchId: string,
): UndoImportResult {
  const batch = db
    .prepare(
      'SELECT imported_count FROM import_batches WHERE id = ?',
    )
    .get(batchId) as { imported_count: number } | undefined;
  const result = db
    .prepare(
      `UPDATE transactions SET deleted_at = ?
       WHERE import_batch_id = ? AND deleted_at IS NULL`,
    )
    .run(new Date().toISOString(), batchId) as { changes?: number | bigint };
  const removed = Number(result.changes ?? 0);
  const expected = Number(batch?.imported_count ?? removed);
  return { removed, remaining: Math.max(0, expected - removed) };
}
