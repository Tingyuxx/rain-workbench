#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 计算下一个时间版本号。
 * 显示 / tag：vYYYY.MM.DD.N
 * package.json：YYYY.M.D-N（合法 semver）
 */
export function computeNextVersion(date = new Date()) {
  const yyyy = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dateDisplay = `${yyyy}.${String(month).padStart(2, '0')}.${String(day).padStart(2, '0')}`;

  let tags: string[];
  try {
    tags = execFileSync('git', ['tag', '-l'], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    throw new Error('无法读取 git tag：请确认当前目录是 git 仓库');
  }

  const prefix = `v${dateDisplay}.`;
  const used = tags
    .filter((tag) => tag.startsWith(prefix))
    .map((tag) => Number(tag.slice(prefix.length)))
    .filter((n) => Number.isInteger(n) && n > 0);

  const sequence = used.length > 0 ? Math.max(...used) + 1 : 1;
  const display = `${dateDisplay}.${sequence}`;

  return {
    display,
    tag: `v${display}`,
    semver: `${yyyy}.${month}.${day}-${sequence}`,
    date: `${yyyy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    sequence,
  };
}

export function writePackageVersion(semver) {
  const pkgPath = path.resolve('package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = semver;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('用法: node scripts/next-version.mjs [--write]');
    console.log('输出: display / tag / semver / date / sequence');
    process.exit(0);
  }

  const result = computeNextVersion();
  if (args.includes('--write')) {
    writePackageVersion(result.semver);
  }
  console.log(JSON.stringify(result, null, 2));
}
