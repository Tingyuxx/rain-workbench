import path from 'node:path';

const PLUGIN_ID_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,62})$/i;

export function isValidPluginId(pluginId: string): boolean {
  if (!pluginId || pluginId.includes('..')) return false;
  return PLUGIN_ID_PATTERN.test(pluginId);
}

/**
 * 把 workbench-plugin://<id>/<path> 解析为插件目录内的真实文件路径。
 * 非法 id、跨插件 host、越界路径、空路径一律返回 null。
 */
export function resolvePluginAsset(
  pluginRoot: string,
  pluginId: string,
  requestUrl: string,
): string | null {
  if (!isValidPluginId(pluginId)) return null;

  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }

  if (url.protocol !== 'workbench-plugin:') return null;
  if (!isValidPluginId(url.hostname)) return null;
  if (url.hostname !== pluginId) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }

  const relative = decoded.replace(/^\/+/, '');
  if (!relative || relative.includes('\0')) return null;

  const root = path.resolve(pluginRoot);
  const resolved = path.resolve(root, relative);
  const rel = path.relative(root, resolved);

  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  return resolved;
}
