import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function tagToPackageVersion(tag) {
  const match = /^v(\d{4})\.(\d{1,2})\.(\d{1,2})\.(\d+)$/.exec(tag);
  if (!match) return null;
  const [, year, month, day, sequence] = match;
  return `${year}.${Number(month)}.${Number(day)}-${sequence}`;
}

/**
 * 校验发布目录：tag 与 package 版本一致、latest.yml 版本一致、
 * 安装包/blockmap/app-update.yml/SHA256SUMS 齐全。
 */
export function checkReleaseArtifacts(releaseDir, rootDir = process.cwd()) {
  const errors = [];
  const packageFile = path.join(rootDir, 'package.json');
  let packageVersion = null;
  try {
    packageVersion = JSON.parse(fs.readFileSync(packageFile, 'utf8')).version;
  } catch (error) {
    errors.push(`无法读取 package.json：${error.message}`);
  }

  const latestFile = path.join(releaseDir, 'latest.yml');
  if (!fs.existsSync(latestFile)) {
    errors.push('release/latest.yml 不存在');
  } else {
    const latest = fs.readFileSync(latestFile, 'utf8');
    const match = /^version:\s*['"]?([^\s'"]+)/m.exec(latest);
    if (!match) {
      errors.push('latest.yml 缺少 version 字段');
    } else if (packageVersion && match[1] !== packageVersion) {
      errors.push(
        `latest.yml 版本 ${match[1]} 与 package.json ${packageVersion} 不一致`,
      );
    }
  }

  const files = fs.existsSync(releaseDir) ? fs.readdirSync(releaseDir) : [];
  const installer = files.find((name) => name.endsWith('.exe'));
  if (!installer) errors.push('release/ 下没有安装包');
  if (!files.some((name) => name.endsWith('.blockmap'))) {
    errors.push('release/ 下没有 blockmap，增量更新不可用');
  }
  if (
    !fs.existsSync(
      path.join(releaseDir, 'win-unpacked', 'resources', 'app-update.yml'),
    )
  ) {
    errors.push('win-unpacked/resources/app-update.yml 不存在');
  }

  const sumsFile = path.join(releaseDir, 'SHA256SUMS.txt');
  if (!fs.existsSync(sumsFile)) {
    errors.push('SHA256SUMS.txt 不存在');
  } else if (installer) {
    const sums = fs.readFileSync(sumsFile, 'utf8');
    if (!sums.includes(installer)) {
      errors.push(`SHA256SUMS.txt 未包含 ${installer}`);
    }
  }

  return { ok: errors.length === 0, errors, packageVersion };
}

function main() {
  const releaseDir = process.argv[2] ?? 'release';
  const tag = process.argv[3];
  const result = checkReleaseArtifacts(releaseDir);

  if (result.packageVersion) {
    if (!tag) {
      console.warn('未提供 tag，跳过 tag 与 package 版本一致性校验');
    } else {
      const expected = tagToPackageVersion(tag);
      if (!expected) {
        result.errors.push(`无法识别的发布 tag：${tag}`);
        result.ok = false;
      } else if (expected !== result.packageVersion) {
        result.errors.push(
          `tag ${tag} 应对应版本 ${expected}，但 package.json 是 ${result.packageVersion}`,
        );
        result.ok = false;
      }
    }
  }

  if (!result.ok) {
    console.error('发布产物校验失败：');
    for (const error of result.errors) console.error(`- ${error}`);
    process.exit(1);
  }
  console.log(`发布产物校验通过：${result.packageVersion}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  main();
}
