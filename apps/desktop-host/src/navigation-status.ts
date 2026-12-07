import fs from 'node:fs/promises';
import type { NavLinkKind } from './navigation-store';

const TIMEOUT_MS = 5000;
const CONCURRENCY = 6;

export interface LinkStatus {
  id: string;
  ok: boolean;
  latencyMs: number | null;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

async function checkOne(
  url: string,
): Promise<{ ok: boolean; latencyMs: number | null }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
      });
    } catch {
      // 网络层直接拒绝 HEAD 时也回退 GET
      response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
      });
      await response.body?.cancel().catch(() => {});
      return { ok: response.ok, latencyMs: Date.now() - started };
    }
    // 部分站点返回 403/405/501 拒绝 HEAD，回退 GET 但立即取消响应体
    if ([403, 405, 501].includes(response.status)) {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
      });
      await response.body?.cancel().catch(() => {});
    }
    return { ok: response.ok, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: null };
  } finally {
    clearTimeout(timer);
  }
}

async function checkPath(
  target: string,
): Promise<{ ok: boolean; latencyMs: number | null }> {
  // UNC 路径或慢盘可能长时间无响应，加 2 秒上限
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      fs.access(target),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), 2000);
      }),
    ]);
    return { ok: true, latencyMs: null };
  } catch {
    return { ok: false, latencyMs: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 分批检查链接可用性：网页检查在线，本地程序/文件检查路径是否存在。
 * 状态只用于当前会话，不落盘。
 */
export async function checkLinks(
  links: Array<{ id: string; url: string; kind?: NavLinkKind }>,
): Promise<LinkStatus[]> {
  if (process.env.WORKBENCH_DISABLE_SITE_CHECK === '1') return [];

  const valid = links.filter(
    (link) =>
      (link.kind !== undefined && link.kind !== 'web') || isHttpUrl(link.url),
  );
  const results: LinkStatus[] = [];
  for (let start = 0; start < valid.length; start += CONCURRENCY) {
    const chunk = valid.slice(start, start + CONCURRENCY);
    const chunkResults = await Promise.all(
      chunk.map(async (link) => ({
        id: link.id,
        ...(link.kind !== undefined && link.kind !== 'web'
          ? await checkPath(link.url)
          : await checkOne(link.url)),
      })),
    );
    results.push(...chunkResults);
  }
  return results;
}
