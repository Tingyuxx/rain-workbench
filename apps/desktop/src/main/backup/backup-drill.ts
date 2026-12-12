import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { BackupDrillResult } from '@workbench/shared/backup/backup';
import { planRestore, type RestoreEntry } from './backup-restore';
import { sqliteIntegrity } from './backup-verify';

export const DRILL_SAMPLE_FILES = 200;
export const DRILL_MAX_FILE_BYTES = 64 * 1024 * 1024;
export const DRILL_MAX_BYTES = 512 * 1024 * 1024;

export interface DrillOptions {
  backupDir: string;
  /** 测试注入：临时目录父级；默认系统临时目录 */
  tempRoot?: string;
  maxFiles?: number;
  maxBytes?: number;
}

function pickEvenly<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, index) =>
    items[Math.floor(index * step)],
  );
}

/** 复制到临时目录并计算副本 SHA-256（证明读+写链路真实可用）。 */
async function copyAndHash(source: string, target: string): Promise<string> {
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const hash = crypto.createHash('sha256');
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  await pipeline(fs.createReadStream(source), tap, fs.createWriteStream(target));
  return hash.digest('hex');
}

function targetFor(base: string, entry: RestoreEntry): string {
  return path.join(base, ...entry.relative.split('/'));
}

/**
 * 恢复演练：从备份抽样复制文件到临时目录并逐项比对 SHA-256，
 * 数据库副本再跑 integrity_check；结束后删除临时目录。
 */
export async function runRestoreDrill(
  options: DrillOptions,
): Promise<BackupDrillResult> {
  const at = new Date().toISOString();
  let files = 0;
  let bytes = 0;
  let databases = 0;
  const tempRoot = await fsp.mkdtemp(
    path.join(options.tempRoot ?? os.tmpdir(), 'workbench-drill-'),
  );
  try {
    const backupDir = path.resolve(options.backupDir);
    const manifest = JSON.parse(
      await fsp.readFile(path.join(backupDir, 'manifest.json'), 'utf8'),
    ) as unknown;
    const plan = planRestore(backupDir, tempRoot, manifest, 'drill');

    const maxFiles = options.maxFiles ?? DRILL_SAMPLE_FILES;
    const budget = options.maxBytes ?? DRILL_MAX_BYTES;
    const eligible = plan.files.filter(
      (entry) => entry.size <= DRILL_MAX_FILE_BYTES,
    );
    let remaining = budget;
    for (const entry of pickEvenly(eligible, maxFiles)) {
      if (entry.size > remaining) continue;
      const digest = await copyAndHash(
        entry.source,
        targetFor(path.join(tempRoot, 'profile'), entry),
      );
      if (!entry.sha256 || digest !== entry.sha256) {
        throw new Error(`演练文件校验失败：${entry.relative}`);
      }
      remaining -= entry.size;
      bytes += entry.size;
      files += 1;
    }

    for (const entry of plan.databases) {
      const target = targetFor(path.join(tempRoot, 'db'), entry);
      const digest = await copyAndHash(entry.source, target);
      if (!entry.sha256 || digest !== entry.sha256) {
        throw new Error(`演练数据库校验失败：${entry.relative}`);
      }
      if (!sqliteIntegrity(target)) {
        throw new Error(`演练数据库完整性失败：${entry.relative}`);
      }
      bytes += entry.size;
      databases += 1;
    }

    return { ok: true, files, bytes, databases, at };
  } catch (error) {
    return {
      ok: false,
      files,
      bytes,
      databases,
      at,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await fsp.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  }
}
