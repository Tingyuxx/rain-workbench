import fs from 'node:fs';
import {
  BrowserWindow,
  dialog,
  shell,
  type OpenDialogOptions,
} from 'electron';
import {
  ErrorCodes,
  fail,
  ok,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import { isAllowedLocalPath } from './protocol/path-guard';

export const LOCAL_NAV_METHODS = new Set([
  'nav.open',
  'nav.openPath',
  'nav.pickPath',
]);

async function handleOpenUrl(params: unknown): Promise<RpcResponse> {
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

async function handleOpenPath(params: unknown): Promise<RpcResponse> {
  const target = (params as { path?: unknown } | undefined)?.path;
  if (!isAllowedLocalPath(target)) {
    return fail('main', ErrorCodes.InvalidParams, 'invalid path');
  }
  // E2E 只验证调用链，不要求路径真实存在
  if (process.env.WORKBENCH_E2E === '1') {
    return ok('main', { ok: true, opened: false, path: target });
  }

  if (!fs.existsSync(target)) {
    return fail('main', ErrorCodes.InvalidParams, '路径不存在');
  }

  const message = await shell.openPath(target);
  return message
    ? fail('main', ErrorCodes.Internal, message)
    : ok('main', { ok: true, opened: true, path: target });
}

async function handlePickPath(params: unknown): Promise<RpcResponse> {
  const kind = (params as { kind?: unknown } | undefined)?.kind;
  if (kind !== 'file' && kind !== 'folder' && kind !== 'app') {
    return fail('main', ErrorCodes.InvalidParams, 'invalid kind');
  }

  if (process.env.WORKBENCH_E2E === '1') {
    return ok('main', { path: null });
  }

  const options: OpenDialogOptions = {
    title: kind === 'folder' ? '选择文件夹' : '选择程序或文件',
    properties: kind === 'folder' ? ['openDirectory'] : ['openFile'],
    ...(kind === 'app'
      ? {
          filters: [
            { name: '程序', extensions: ['exe', 'bat', 'cmd', 'lnk'] },
          ],
        }
      : {}),
  };
  const window = BrowserWindow.getAllWindows()[0];
  const result = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  return ok('main', {
    path: result.canceled ? null : (result.filePaths[0] ?? null),
  });
}

// 打开外部网址或本地程序/文件夹；E2E 下不真正调用系统
export async function handleLocalNav(
  method: string,
  params: unknown,
): Promise<RpcResponse> {
  if (method === 'nav.openPath') return handleOpenPath(params);
  if (method === 'nav.pickPath') return handlePickPath(params);
  return handleOpenUrl(params);
}
