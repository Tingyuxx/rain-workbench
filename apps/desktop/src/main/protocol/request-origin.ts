/**
 * 自定义协议的 Origin 白名单：
 * - 无 Origin / "null"：主窗口（file://）与同源资源加载
 * - workbench-plugin://：插件 iframe
 * - 开发模式下的 localhost：Vite dev server
 * 其他来源一律拒绝，避免外部页面读取本地媒体或插件资源。
 */
export function isAllowedRequestOrigin(
  origin: string | null,
  options: { isPackaged: boolean },
): boolean {
  if (!origin || origin === 'null') return true;
  if (origin.startsWith('workbench-plugin://')) return true;
  if (options.isPackaged) return false;

  try {
    const url = new URL(origin);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}
