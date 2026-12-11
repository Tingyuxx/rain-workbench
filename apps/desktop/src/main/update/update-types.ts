import type { UpdatePreferences } from '@workbench/shared/update/update';

export const UPDATE_RELEASE_BASE_URL =
  'https://github.com/Tingyuxx/rain-workbench/releases/tag';

export function markAttempt(
  preferences: UpdatePreferences,
  at: string,
): UpdatePreferences {
  return { ...preferences, lastAttemptAt: at };
}

export function markSuccess(
  preferences: UpdatePreferences,
  at: string,
): UpdatePreferences {
  return { ...preferences, lastCheckedAt: at, lastCheckFailed: false };
}

export function markFailure(
  preferences: UpdatePreferences,
): UpdatePreferences {
  return { ...preferences, lastCheckFailed: true };
}

export interface UpdateInfoLike {
  version: string;
  releaseName?: string;
  releaseNotes?: string | Array<{ version?: string; note?: string }>;
  releaseDate?: string;
  tag?: string;
  files?: Array<{ size?: number; url?: string; sha512?: string }>;
}

export interface UpdateProgressLike {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  channel?: string | null;
  on(event: string, listener: (...args: any[]) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(cancellationToken?: unknown): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

/** electron-updater 的 CancellationToken 最小封装，便于纯逻辑层注入与测试。 */
export interface DownloadCancellation {
  token: unknown;
  cancel: () => void;
}

export interface DownloadDescriptor {
  url: string;
  fileName: string;
  size?: number;
  sha512: string;
}

export interface UpdateDownloaderHandlers {
  onProgress: (progress: UpdateProgressLike) => void;
  onNotice?: (message?: string) => void;
  onDone: (filePath: string) => void;
  onError: (error: unknown) => void;
}

/**
 * 自研下载器：支持暂停与取消。继续下载再次调用 start，
 * 内部按 `.part` 文件大小自动断点续传。
 */
export interface UpdateDownloaderLike {
  start(
    descriptor: DownloadDescriptor,
    handlers: UpdateDownloaderHandlers,
    options?: { segments?: number; mirror?: string },
  ): void;
  pause(): void;
  cancel(): void;
}

/** 备用镜像按「前缀 + 原始地址」拼接，前缀末尾斜杠去重。 */
export function buildMirrorUrl(prefix: string, url: string): string {
  return `${prefix.replace(/\/+$/, '')}/${url}`;
}

/** 从更新元数据构造下载描述；缺少 tag/文件名/校验值时返回 null 走回退路径。 */
export function downloadDescriptorOf(
  info: UpdateInfoLike,
  downloadBaseUrl: string,
): DownloadDescriptor | null {
  const base = downloadBaseUrl.replace(/\/$/, '');
  const tag = info.tag;
  const file = (info.files ?? []).find((item) => item.url && item.sha512);
  if (!base || !tag || /[\\/]/.test(tag) || !file?.url || !file.sha512) {
    return null;
  }
  // 文件名来自更新元数据，只取最后一段，避免路径穿越到缓存目录之外
  const fileName = file.url.split(/[\\/]/).pop() ?? '';
  if (!fileName || fileName === '.' || fileName === '..') return null;
  return {
    url: `${base}/${tag}/${file.url}`,
    fileName,
    size: file.size,
    sha512: file.sha512,
  };
}

export interface ReleaseNotesResult {
  notes?: string[];
  publishedAt?: string;
  size?: number;
}

export interface UpdateServiceOptions {
  updater: UpdaterLike;
  currentVersion: string;
  isPackaged: boolean;
  preferences?: UpdatePreferences;
  savePreferences?: (preferences: UpdatePreferences) => Promise<void> | void;
  releaseBaseUrl?: string;
  fetchReleaseNotes?: (
    displayVersion: string,
  ) => Promise<ReleaseNotesResult | null>;
  now?: () => number;
  downloadStallMs?: number;
  downloadRetryDelayMs?: number;
  maxDownloadAttempts?: number;
  createCancellationToken?: () => DownloadCancellation;
  downloader?: UpdateDownloaderLike;
  install?: (filePath: string) => void;
  installOnQuit?: (filePath: string) => (() => void) | void;
  snoozeMs?: number;
}

/** 网络抖动、HTTP 失败或下载损坏值得自动重试；磁盘/权限错误不重试。 */
export function isRetryableDownloadError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  return /ECONNRESET|ECONNABORTED|ETIMEDOUT|ENOTFOUND|EPIPE|socket hang up|net::|ERR_INTERNET|aborted|checksum|sha512|HTTP\s+[45]\d\d/i.test(
    raw,
  );
}

export function describeUpdateError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);

  if (/No published versions/i.test(raw)) {
    return '还没有可用的发布版本（请确认最新 Release 含 latest.yml）';
  }
  if (/latest\.yml/i.test(raw)) {
    return '最新 Release 缺少 latest.yml，无法检查更新';
  }
  if (/checksum|sha512/i.test(raw)) {
    return '安装包校验失败，请重新下载';
  }
  if (/HTTP\s+4\d\d/i.test(raw)) {
    return '下载地址不可用（HTTP 4xx），请稍后重试或检查更新源';
  }
  if (/HTTP\s+5\d\d/i.test(raw)) {
    return '更新服务器暂时不可用（HTTP 5xx），请稍后重试';
  }
  if (/ENOSPC|no space/i.test(raw)) {
    return '磁盘空间不足，无法下载更新';
  }
  if (/EACCES|EPERM|permission/i.test(raw)) {
    return '没有写入权限，请检查安装目录或安全软件';
  }
  if (
    /net::|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|ERR_INTERNET|proxy/i.test(raw)
  ) {
    return '网络连接失败，请检查网络或代理后重试';
  }

  return raw;
}

function stripMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/^\s*([-*_])\1{2,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n');
}

export function normalizeReleaseNotes(
  value: UpdateInfoLike['releaseNotes'],
): string[] | undefined {
  const raw = Array.isArray(value)
    ? value
        .map((item) => (typeof item === 'string' ? item : (item?.note ?? '')))
        .join('\n\n')
    : typeof value === 'string'
      ? value
      : '';
  const plain = stripMarkdown(
    raw
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\r\n/g, '\n'),
  ).trim();
  const clean = plain.slice(0, 4000);
  if (!clean) return undefined;
  return clean
    .split(/\n{2,}/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function updateSizeOf(info: UpdateInfoLike): number | undefined {
  const sizes = (info.files ?? [])
    .map((file) => file.size ?? 0)
    .filter((size) => Number.isFinite(size) && size > 0);
  return sizes.length > 0 ? Math.max(...sizes) : undefined;
}
