import type { Migration } from '@workbench/storage';

/**
 * media.db 的迁移列表，按顺序新追加；不要修改已发布的迁移。
 * 首个迁移同时兼容旧库（表已存在、无 user_version）与新库。
 */
export const mediaMigrations: Migration[] = [
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        original_name TEXT NOT NULL,
        relative_path TEXT NOT NULL UNIQUE,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        created TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        favorite INTEGER NOT NULL DEFAULT 0,
        thumb_path TEXT,
        duration REAL
      );
      CREATE INDEX IF NOT EXISTS idx_assets_sha ON assets(sha256);
      CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind);
    `);

    const columns = db
      .prepare('PRAGMA table_info(assets)')
      .all() as unknown as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'tags')) {
      db.exec("ALTER TABLE assets ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'");
    }
    if (!columns.some((column) => column.name === 'favorite')) {
      db.exec(
        'ALTER TABLE assets ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0',
      );
    }
    if (!columns.some((column) => column.name === 'thumb_path')) {
      db.exec('ALTER TABLE assets ADD COLUMN thumb_path TEXT');
    }
    if (!columns.some((column) => column.name === 'duration')) {
      db.exec('ALTER TABLE assets ADD COLUMN duration REAL');
    }
  },
  // 查重靠 (sha256, kind) 唯一索引兜底，避免并发导入同内容时各插一行
  (db) => {
    db.exec(`
      DELETE FROM assets
      WHERE rowid NOT IN (
        SELECT MIN(rowid) FROM assets GROUP BY kind, sha256
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_assets_sha_kind
        ON assets(sha256, kind);
    `);
  },
];
