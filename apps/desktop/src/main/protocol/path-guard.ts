import path from 'node:path';

const MAX_LENGTH = 4096;

/**
 * 本地打开只接受本机绝对路径：拒绝 UNC 网络共享、空字节与超长路径，
 * 避免一次点击触发 SMB 凭据泄露或异常系统调用。
 */
export function isAllowedLocalPath(target: unknown): target is string {
  if (typeof target !== 'string') return false;
  if (target.length === 0 || target.length > MAX_LENGTH) return false;
  if (target.includes('\0')) return false;
  if (target.startsWith('\\\\') || target.startsWith('//')) return false;
  return path.isAbsolute(target);
}
