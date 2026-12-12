import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface BackedUpFile {
  /** 相对 profile 根的 POSIX 路径 */
  path: string;
  size: number;
  mtimeMs: number;
  sha256: string;
}

/** 流式计算文件 SHA-256，避免整文件读入内存。 */
export async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

async function copyOne(
  src: string,
  dest: string,
  rel: string,
): Promise<BackedUpFile> {
  const srcStat = await fsp.stat(src);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await fsp.copyFile(src, dest);
  // 以复制后的实际大小入清单，避免源文件在备份窗口内被追加导致校验不符
  const destStat = await fsp.stat(dest);
  return {
    path: rel,
    size: destStat.size,
    mtimeMs: srcStat.mtimeMs,
    sha256: await sha256File(dest),
  };
}

/**
 * 递归复制 sourceRoot 到 destRoot，跳过 isExcluded 命中的路径。
 * 不跟随符号链接 / junction，避免备份逃逸与循环。
 */
export async function copyTree(
  sourceRoot: string,
  destRoot: string,
  isExcluded: (rel: string) => boolean,
): Promise<BackedUpFile[]> {
  const files: BackedUpFile[] = [];

  async function visit(dir: string, relDir: string): Promise<void> {
    const items = await fsp.readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const rel = relDir ? `${relDir}/${item.name}` : item.name;
      const abs = path.join(dir, item.name);
      if (item.isSymbolicLink()) continue;
      if (item.isDirectory()) {
        if (isExcluded(rel)) continue;
        await visit(abs, rel);
        continue;
      }
      if (!item.isFile()) continue;
      if (isExcluded(rel)) continue;
      files.push(await copyOne(abs, path.join(destRoot, rel), rel));
    }
  }

  await visit(sourceRoot, '');
  return files;
}
