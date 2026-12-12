import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const RESTORE_MARKER = '.restore-pending.json';

export interface RestoreMarker {
  backupDir: string;
  createdAt: string;
}

export interface RestoreEntry {
  relative: string;
  source: string;
  target: string;
  size: number;
  sha256: string;
}

export interface RestorePlan {
  files: RestoreEntry[];
  databases: RestoreEntry[];
  safetyName: string;
  /** 备份的媒体范围；非 all 时恢复需保留当前未备份的媒体 */
  mediaMode: 'all' | 'no-videos' | 'data-only';
  /** 备份创建时的应用版本；旧备份可能缺失 */
  appVersion: string | null;
}

export interface RestoreHooks {
  showError?: (message: string) => void;
}

/** 相对路径解析到 root 内，拒绝绝对路径与 `..` 穿越。 */
export function safeRelative(root: string, relative: string): string | null {
  if (!relative || relative.includes('\0') || path.isAbsolute(relative)) {
    return null;
  }
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, relative);
  const diff = path.relative(resolvedRoot, target);
  if (
    !diff ||
    diff === '..' ||
    diff.startsWith(`..${path.sep}`) ||
    path.isAbsolute(diff)
  ) {
    return null;
  }
  return target;
}

function fromSegments(base: string, relative: string): string {
  return path.join(base, ...relative.split('/'));
}

export function stampForRestore(now = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  );
}

function parseEntries(
  raw: unknown,
  kind: 'files' | 'databases',
  backupDir: string,
  profileDir: string,
  seen: Set<string>,
): RestoreEntry[] {
  if (!Array.isArray(raw)) {
    throw new Error(`备份清单缺少 ${kind}`);
  }
  const entries: RestoreEntry[] = [];
  for (const item of raw) {
    const record = (item ?? {}) as {
      path?: unknown;
      size?: unknown;
      sha256?: unknown;
    };
    // 统一成 POSIX，避免反斜杠清单绕过后续 startsWith('data/') 的严格判定
    const relative =
      typeof record.path === 'string' ? record.path.replace(/\\/g, '/') : '';
    const target = safeRelative(profileDir, relative);
    if (!target) throw new Error(`备份路径不安全：${relative || '(空)'}`);
    if (seen.has(relative)) throw new Error(`备份含重复路径：${relative}`);
    seen.add(relative);
    const base = kind === 'files' ? 'profile' : 'db';
    entries.push({
      relative,
      source: fromSegments(path.join(backupDir, base), relative),
      target,
      size: typeof record.size === 'number' ? record.size : 0,
      sha256: typeof record.sha256 === 'string' ? record.sha256 : '',
    });
  }
  return entries;
}

/** 依据 manifest 生成恢复计划；所有路径已做逃逸校验。 */
export function planRestore(
  backupDir: string,
  profileDir: string,
  manifest: unknown,
  stamp: string,
): RestorePlan {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('备份清单无效');
  }
  const record = manifest as {
    format?: unknown;
    files?: unknown;
    databases?: unknown;
    media?: unknown;
    mediaMode?: unknown;
    appVersion?: unknown;
  };
  if (record.format !== 1) {
    throw new Error(
      `备份格式 v${String(record.format ?? '?')} 与当前应用不兼容，` +
        '请先升级应用或使用对应版本恢复',
    );
  }
  const mediaMode: RestorePlan['mediaMode'] =
    record.mediaMode === 'all' ||
    record.mediaMode === 'no-videos' ||
    record.mediaMode === 'data-only'
      ? record.mediaMode
      : record.media === false
        ? 'data-only'
        : 'all';
  const seen = new Set<string>();
  return {
    files: parseEntries(record.files, 'files', backupDir, profileDir, seen),
    databases: parseEntries(
      record.databases,
      'databases',
      backupDir,
      profileDir,
      seen,
    ),
    safetyName: `data.restore-backup-${stamp}`,
    mediaMode,
    appVersion:
      typeof record.appVersion === 'string' && record.appVersion
        ? record.appVersion
        : null,
  };
}

async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

/** 逐文件核对大小与 SHA-256，任一不符即拒绝恢复。 */
export async function verifyRestorePlan(plan: RestorePlan): Promise<void> {
  for (const entry of [...plan.files, ...plan.databases]) {
    const stat = await fsp.stat(entry.source).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw new Error(`备份文件缺失：${entry.relative}`);
    }
    if (stat.size !== entry.size) {
      throw new Error(`备份文件大小不符：${entry.relative}`);
    }
    if (!entry.sha256) {
      throw new Error(`备份清单缺少校验值：${entry.relative}`);
    }
    const digest = await sha256File(entry.source);
    if (digest !== entry.sha256) {
      throw new Error(`备份文件校验失败：${entry.relative}`);
    }
  }
}

const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

/** 严格复制：任何失败都上抛，用于 data/ 与数据库等关键数据。 */
async function copyStrict(source: string, target: string): Promise<void> {
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.copyFile(source, target);
}

/**
 * 尽力复制：仅用于 profile 根的非数据文件（可能被 Chromium 占用的运行时
 * 文件）。被占用时跳过；其它错误仍上抛。
 */
async function copyBestEffort(source: string, target: string): Promise<void> {
  try {
    await copyStrict(source, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code && LOCKED_CODES.has(code)) {
      console.warn(`[backup] 恢复跳过被占用文件：${target}`);
      return;
    }
    throw error;
  }
}

async function removeSafetyBackups(profileDir: string): Promise<void> {
  const items = await fsp
    .readdir(profileDir, { withFileTypes: true })
    .catch(() => []);
  for (const item of items) {
    if (item.name.startsWith('data.restore-backup-')) {
      await fsp
        .rm(path.join(profileDir, item.name), { recursive: true, force: true })
        .catch(() => {});
    }
  }
}

/**
 * 停写状态下替换数据：先备份当前 data 到安全副本，再写回文件与数据库。
 * 失败时回滚 data 并抛出，调用方决定是否提示。
 */
export async function applyRestore(
  profileDir: string,
  plan: RestorePlan,
): Promise<void> {
  const dataDir = path.join(profileDir, 'data');
  const safety = path.join(profileDir, plan.safetyName);

  await removeSafetyBackups(profileDir);

  // 只有成功把原 data 挪走后，失败回滚才有意义；ENOENT 表示原本无 data。
  let movedOriginal = false;
  let createdDataDir = false;
  try {
    try {
      await fsp.rename(dataDir, safety);
      movedOriginal = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      createdDataDir = true;
    }

    for (const entry of plan.files) {
      // data/ 下是用户数据，必须严格写回；profile 根可能混有被占用的运行时文件
      if (entry.relative.startsWith('data/')) {
        await copyStrict(entry.source, entry.target);
      } else {
        await copyBestEffort(entry.source, entry.target);
      }
    }
    for (const entry of plan.databases) {
      await copyStrict(entry.source, entry.target);
    }

    // 备份设置/状态不随备份走；从安全副本回填，避免恢复后 targetDir 等被重置
    if (movedOriginal) {
      const safetyBackup = path.join(safety, 'backup');
      const hasSettings = await fsp
        .stat(safetyBackup)
        .then((stat) => stat.isDirectory())
        .catch(() => false);
      if (hasSettings) {
        await fsp.cp(safetyBackup, path.join(dataDir, 'backup'), {
          recursive: true,
        });
      }
    }

    // 部分备份未含全部媒体：把未备份的媒体从安全副本回填，避免恢复后丢失
    if (movedOriginal && plan.mediaMode !== 'all') {
      const rel =
        plan.mediaMode === 'no-videos'
          ? ['media-store', 'media', 'videos']
          : ['media-store', 'media'];
      // safety 即原 data 目录的内容（data 被整体改名）
      const source = path.join(safety, ...rel);
      const target = path.join(dataDir, ...rel);
      const hasMedia = await fsp
        .stat(source)
        .then((stat) => stat.isDirectory())
        .catch(() => false);
      if (hasMedia) {
        await fsp.cp(source, target, { recursive: true });
      }
    }

    // 删除对账标记，下次启动重建媒体对账
    await fsp.rm(
      path.join(dataDir, 'media-store', 'media', '.reconciled-at'),
      { force: true },
    );
  } catch (error) {
    if (movedOriginal) {
      // 删除本次新写入的 data，并把原数据挪回
      await fsp.rm(dataDir, { recursive: true, force: true }).catch(() => {});
      await fsp.rename(safety, dataDir).catch(() => {});
    } else if (createdDataDir) {
      // 原本没有 data，清理新建的半成品；绝不能误删已有数据
      await fsp.rm(dataDir, { recursive: true, force: true }).catch(() => {});
    }
    throw error;
  }
}

export async function writeRestoreMarker(
  profileDir: string,
  marker: RestoreMarker,
): Promise<void> {
  await fsp.mkdir(profileDir, { recursive: true });
  await fsp.writeFile(
    path.join(profileDir, RESTORE_MARKER),
    `${JSON.stringify(marker, null, 2)}\n`,
    'utf8',
  );
}

export async function readRestoreMarker(
  profileDir: string,
): Promise<RestoreMarker | null> {
  try {
    const raw = await fsp.readFile(
      path.join(profileDir, RESTORE_MARKER),
      'utf8',
    );
    const parsed = JSON.parse(raw) as Partial<RestoreMarker>;
    if (typeof parsed.backupDir !== 'string' || !parsed.backupDir) return null;
    return {
      backupDir: parsed.backupDir,
      createdAt: String(parsed.createdAt ?? ''),
    };
  } catch {
    return null;
  }
}

export async function clearRestoreMarker(profileDir: string): Promise<void> {
  await fsp.rm(path.join(profileDir, RESTORE_MARKER), { force: true });
}

/**
 * 启动时若存在恢复标记：校验 → 替换数据 → 删除标记。
 * 失败时回滚并提示，继续用旧数据启动。
 */
export async function restoreOnStartup(
  profileDir: string,
  hooks: RestoreHooks = {},
): Promise<boolean> {
  const marker = await readRestoreMarker(profileDir);
  if (!marker) return false;

  try {
    const manifestRaw = await fsp.readFile(
      path.join(marker.backupDir, 'manifest.json'),
      'utf8',
    );
    const plan = planRestore(
      marker.backupDir,
      profileDir,
      JSON.parse(manifestRaw),
      stampForRestore(),
    );
    await verifyRestorePlan(plan);
    await applyRestore(profileDir, plan);
    await clearRestoreMarker(profileDir);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    hooks.showError?.(
      `恢复备份失败：${message}\n将继续使用原有数据启动。`,
    );
    await clearRestoreMarker(profileDir).catch(() => {});
    return false;
  }
}
