import { shell } from 'electron';
import {
  ErrorCodes,
  fail,
  ok,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';

export const LOCAL_NAV_METHODS = new Set(['nav.open']);

// 打开外部网址：只放行 http/https；E2E 下不真正调用系统浏览器
export async function handleLocalNav(
  _method: string,
  params: unknown,
): Promise<RpcResponse> {
  const url = (params as { url?: unknown } | undefined)?.url;
  if (typeof url !== 'string') {
    return fail('main', ErrorCodes.InvalidParams, 'invalid url');
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return fail('main', ErrorCodes.InvalidParams, 'invalid url');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fail('main', ErrorCodes.InvalidParams, '仅支持 http/https 网址');
  }

  if (process.env.WORKBENCH_E2E === '1') {
    return ok('main', { ok: true, opened: false, url: parsed.toString() });
  }

  await shell.openExternal(parsed.toString());
  return ok('main', { ok: true, opened: true, url: parsed.toString() });
}
