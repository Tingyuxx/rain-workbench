import type { BackupMediaMode } from './backup';

/**
 * 备份排除规则与数据库识别。全部为纯函数，便于单测并供宿主与主进程共用。
 * 入参统一为相对 profile 根的路径，比较前转为 POSIX 分隔符。
 */

// 当 profile 根被 WORKBENCH_PROFILE_DIR 指向 userData 时，这些 Chromium 运行时
// 目录会落在 profile 根第一层；它们属于活跃存储/缓存，不可安全复制。
const CHROMIUM_TOP_DIRS = new Set([
  'Local Storage',
  'Session Storage',
  'IndexedDB',
  'Network',
  'Cache',
  'Code Cache',
  'GPUCache',
  'GPUPersistentCache',
  'DawnCache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'ShaderCache',
  'GrShaderCache',
  'GraphiteDawnCache',
  'Shared Dictionary',
  'blob_storage',
  'Extension State',
  'Crashpad',
  'logs',
]);

// Chromium 在 userData 根散落的单文件，同样属于运行时状态，不备份。
const CHROMIUM_TOP_FILES = new Set([
  'Local State',
  'Preferences',
  'DIPS',
  'DevToolsActivePort',
  'First Run',
  'declarative_performance_observer.db',
]);

// 目录级排除：命中目录本身或其下所有内容。
const EXCLUDED_PREFIXES = [
  'data/media-store/media/.uploads',
  'data/update/cache',
  'data/backup',
];

// 精确排除的文件。
const EXCLUDED_EXACT = new Set([
  'ai/key.bin',
  'data/media-store/media/.reconciled-at',
  '.restore-pending.json',
]);

// 原子写留下的临时文件：`.name.<uuid>.tmp`
const TEMP_FILE_PATTERN = /(^|\/)\..*\.tmp$/;

const DB_WAL_SUFFIXES = ['.db-wal', '.db-shm', '.db-journal'];

export function toPosix(relativePath: string): string {
  return relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** 是否为受管的 SQLite 数据库文件（仅 data/ 下的 .db）。 */
export function isDatabaseFile(relativePath: string): boolean {
  const rel = toPosix(relativePath);
  return rel.startsWith('data/') && rel.endsWith('.db');
}

/** 是否属于媒体库目录（含 media.db），仅数据模式据此整体排除。 */
export function isMediaPath(relativePath: string): boolean {
  const rel = toPosix(relativePath);
  return rel === 'data/media-store/media' || rel.startsWith('data/media-store/media/');
}

/** 是否为视频原文件目录（不含视频模式据此排除，保留缩略图与索引）。 */
export function isVideoPath(relativePath: string): boolean {
  const rel = toPosix(relativePath);
  return (
    rel === 'data/media-store/media/videos' ||
    rel.startsWith('data/media-store/media/videos/')
  );
}

/** 判断某个相对路径是否应在普通文件复制阶段被排除。 */
export function isExcludedPath(relativePath: string): boolean {
  const rel = toPosix(relativePath);
  if (!rel) return false;

  const top = rel.split('/')[0];
  if (CHROMIUM_TOP_DIRS.has(top)) return true;
  if (CHROMIUM_TOP_FILES.has(top)) return true;
  // 恢复时的安全副本与进行中的临时目录
  if (top.startsWith('data.restore-backup-')) return true;
  if (top.startsWith('.workbench-tmp-')) return true;

  if (EXCLUDED_EXACT.has(rel)) return true;

  for (const prefix of EXCLUDED_PREFIXES) {
    if (rel === prefix || rel.startsWith(`${prefix}/`)) return true;
  }

  if (TEMP_FILE_PATTERN.test(rel)) return true;

  // 数据库由 VACUUM INTO 快照单独处理，WAL/SHM/JOURNAL 一并跳过
  if (isDatabaseFile(rel)) return true;
  if (DB_WAL_SUFFIXES.some((suffix) => rel.endsWith(suffix))) return true;

  return false;
}

export interface SkipFilterOptions {
  /** 差异预览需要保留数据库文件参与比对，即使普通复制会跳过它们 */
  keepDatabases?: boolean;
}

/** 生成与备份一致的跳过规则（排除项 + 媒体三态），供备份与差异预览共用。 */
export function makeSkipFilter(
  mediaMode: BackupMediaMode,
  options: SkipFilterOptions = {},
): (relative: string) => boolean {
  const keepDatabases = options.keepDatabases === true;
  return (relative) => {
    if (mediaMode === 'data-only' && isMediaPath(relative)) return true;
    if (mediaMode === 'no-videos' && isVideoPath(relative)) return true;
    if (keepDatabases && isDatabaseFile(relative)) return false;
    return isExcludedPath(relative);
  };
}

/** 写入 manifest 的排除说明，供恢复端与用户查看。 */
export const EXCLUDED_PATTERNS: string[] = [
  '*.db / *.db-wal / *.db-shm / *.db-journal（改用 VACUUM INTO 快照）',
  'data/media-store/media/.uploads/',
  'data/media-store/media/.reconciled-at',
  'data/update/cache/',
  'data/backup/',
  'ai/key.bin',
  '.restore-pending.json',
  'data.restore-backup-*',
  '.workbench-tmp-*',
  '.*.tmp',
  ...[...CHROMIUM_TOP_DIRS].map((name) => `${name}/（Chromium 活跃存储与缓存）`),
];
