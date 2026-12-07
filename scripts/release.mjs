#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { computeNextVersion, writePackageVersion } from './next-version.mjs';

function git(args, options = {}) {
  const output = execFileSync('git', args, { encoding: 'utf8', ...options });
  return typeof output === 'string' ? output.trim() : '';
}

function fail(message) {
  console.error(`\n发版中止：${message}\n`);
  process.exit(1);
}

const status = git(['status', '--porcelain']);
if (status) {
  fail('工作区有未提交改动。请先提交或暂存，再运行 pnpm release。');
}

const result = computeNextVersion();
const existingTag = git(['tag', '-l', result.tag]);
if (existingTag) {
  fail(`tag ${result.tag} 已存在，请重新计算版本。`);
}

const changelogPath = 'CHANGELOG.md';
if (!fs.existsSync(changelogPath)) {
  fail('找不到 CHANGELOG.md。');
}

const marker = '## [Unreleased]';
let changelog = fs.readFileSync(changelogPath, 'utf8');
const markerIndex = changelog.indexOf(marker);
if (markerIndex === -1) {
  fail('CHANGELOG.md 缺少 "## [Unreleased]" 节。');
}

const afterMarker = changelog.slice(markerIndex + marker.length);
const nextHeading = afterMarker.search(/\n## \[/);
const rawBody = nextHeading === -1 ? afterMarker : afterMarker.slice(0, nextHeading);
const body = rawBody.trim() || '- 无';
const tail = nextHeading === -1 ? '' : afterMarker.slice(nextHeading);

changelog =
  changelog.slice(0, markerIndex) +
  `## [Unreleased]\n\n## [${result.tag}] - ${result.date}\n\n${body}\n` +
  tail;

// 校验全部通过后再落盘，避免中途失败留下被改写的版本号
writePackageVersion(result.semver);
fs.writeFileSync(changelogPath, changelog);

git(['add', 'package.json', changelogPath], { stdio: 'inherit' });
git(['commit', '-m', `chore(release): ${result.tag}`], { stdio: 'inherit' });
git(['tag', '-a', result.tag, '-m', result.tag], { stdio: 'inherit' });

console.log(`
已创建版本 ${result.tag}
  package.json version: ${result.semver}

尚未推送。确认后执行：
  git push origin main
  git push origin ${result.tag}

推送 tag 后 GitHub Actions 会构建安装包并创建 Release。
`);
