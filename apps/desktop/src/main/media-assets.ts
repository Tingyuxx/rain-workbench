import path from 'node:path';

export const MEDIA_SCHEME = 'workbench-media';

const mediaTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogg': 'video/ogg',
  '.ogv': 'video/ogg',
};

export type RangeResult = { start: number; end: number } | null | 'invalid';

export function parseRange(
  header: string | null | undefined,
  size: number,
): RangeResult {
  if (!header) return null;

  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return 'invalid';

  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return 'invalid';

  let start: number;
  let end: number;

  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size <= 0) {
      return 'invalid';
    }
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startRaw);
    end = endRaw ? Math.min(Number(endRaw), size - 1) : size - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return 'invalid';
    }
  }

  if (size <= 0 || start < 0 || start >= size || end < start) {
    return 'invalid';
  }

  return { start, end };
}

export function mediaContentType(filePath: string): string | null {
  return mediaTypes[path.extname(filePath).toLowerCase()] ?? null;
}

export function resolveMediaFile(
  root: string,
  requestUrl: string,
): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }

  if (url.protocol !== `${MEDIA_SCHEME}:` || url.hostname !== 'asset') {
    return null;
  }

  let relative: string;
  try {
    relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (!relative) return null;

  const file = path.resolve(root, relative);
  const resolvedRoot = path.resolve(root);
  const diff = path.relative(resolvedRoot, file);
  if (!diff || diff.startsWith('..') || path.isAbsolute(diff)) {
    return null;
  }

  if (!mediaContentType(file)) return null;
  return file;
}
