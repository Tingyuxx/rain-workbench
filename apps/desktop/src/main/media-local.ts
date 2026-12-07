import { clipboard, shell } from 'electron';
import {
  ErrorCodes,
  fail,
  ok,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import { resolveMediaFile } from './media-assets';

export const LOCAL_MEDIA_METHODS = new Set([
  'media.reveal',
  'media.copyPath',
  'media.open',
]);

// 本地文件操作由主进程处理；只接受媒体协议 URL 并限定在媒体目录内
export async function handleLocalMedia(
  method: string,
  params: unknown,
  mediaRoot: string,
): Promise<RpcResponse> {
  const url = (params as { url?: unknown } | undefined)?.url;
  if (typeof url !== 'string') {
    return fail('main', ErrorCodes.InvalidParams, 'invalid url');
  }
  const filePath = resolveMediaFile(mediaRoot, url);
  if (!filePath) {
    return fail('main', ErrorCodes.InvalidParams, 'invalid media url');
  }

  if (method === 'media.copyPath') {
    clipboard.writeText(filePath);
    return ok('main', { ok: true, path: filePath });
  }
  if (method === 'media.reveal') {
    shell.showItemInFolder(filePath);
    return ok('main', { ok: true });
  }

  const message = await shell.openPath(filePath);
  return message
    ? fail('main', ErrorCodes.Internal, message)
    : ok('main', { ok: true });
}
