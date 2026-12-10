const TIMEOUT_MS = 5000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_ICON_BYTES = 128 * 1024;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** 拒绝本机、内网、链路本地与元数据地址，避免抓取图标时 SSRF。 */
export function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host === '::1' || host === '::' || host === '0.0.0.0') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;

  const parts = host.split('.');
  if (parts.length === 4 && parts.every((part) => /^\d{1,3}$/.test(part))) {
    const [a, b] = parts.map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  return false;
}

/** 手动处理跳转；每一跳都重新校验协议与主机，最多 3 次。 */
async function safeFetch(
  rawUrl: string,
  signal: AbortSignal,
): Promise<Response | null> {
  let current = rawUrl;
  for (let hop = 0; hop <= 3; hop += 1) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isPrivateHostname(parsed.hostname)) return null;

    const response = await fetch(current, { signal, redirect: 'manual' });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return null;
      current = new URL(location, current).toString();
      continue;
    }
    return response;
  }
  return null;
}

/**
 * 从首页 HTML 中挑出最合适的图标链接（apple-touch-icon 优先于普通 icon）。
 */
export function parseIconHref(html: string, baseUrl: string): string | null {
  const candidates: Array<{ href: string; score: number }> = [];
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel =
      tag.match(/\brel\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase() ?? '';
    const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (!href) continue;

    let score = 0;
    if (rel.includes('apple-touch-icon')) score = 3;
    else if (rel.includes('shortcut icon')) score = 2;
    else if (rel.includes('icon')) score = 1;
    if (score === 0) continue;

    try {
      candidates.push({ href: new URL(href, baseUrl).toString(), score });
    } catch {
      // 忽略无法解析的链接
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.href ?? null;
}

async function withTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await task(controller.signal);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readLimited(
  response: Response,
  max: number,
): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) return null;
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

async function fetchText(url: string): Promise<string | null> {
  return withTimeout(async (signal) => {
    const response = await safeFetch(url, signal);
    if (!response || !response.ok) return null;
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('text/html')) return null;
    const buffer = await readLimited(response, MAX_HTML_BYTES);
    return buffer ? buffer.toString('utf8') : null;
  });
}

async function fetchImage(url: string): Promise<string | null> {
  return withTimeout(async (signal) => {
    const response = await safeFetch(url, signal);
    if (!response || !response.ok) return null;
    const type = (response.headers.get('content-type') ?? '').split(';')[0];
    if (!type.startsWith('image/')) return null;
    const buffer = await readLimited(response, MAX_ICON_BYTES);
    return buffer ? `data:${type};base64,${buffer.toString('base64')}` : null;
  });
}

export type IconPackSource = 'dashboard' | 'simple';

/**
 * 图标库地址：slug 只允许字母数字与 ._-，避免拼出任意 URL。
 */
export function iconPackUrl(
  slug: string,
  source: IconPackSource,
): string | null {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9._-]{1,64}$/.test(clean)) return null;
  return source === 'simple'
    ? `https://cdn.simpleicons.org/${clean}`
    : `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/${clean}.svg`;
}

export async function fetchIconPack(
  slug: string,
  source: IconPackSource,
): Promise<string | null> {
  if (process.env.WORKBENCH_DISABLE_ICON_FETCH === '1') return null;
  const url = iconPackUrl(slug, source);
  return url ? fetchImage(url) : null;
}

/**
 * 抓取站点图标并转成 data URL：先试 /favicon.ico，再解析首页的 icon 链接。
 * 失败返回 null，由界面用首字母兜底。
 */
export async function fetchFavicon(rawUrl: string): Promise<string | null> {
  if (process.env.WORKBENCH_DISABLE_ICON_FETCH === '1') return null;
  if (!isHttpUrl(rawUrl)) return null;

  const target = new URL(rawUrl);
  const direct = await fetchImage(`${target.origin}/favicon.ico`);
  if (direct) return direct;

  const html = await fetchText(target.href);
  if (!html) return null;
  const href = parseIconHref(html, target.href);
  if (!href || !isHttpUrl(href)) return null;
  return fetchImage(href);
}
