#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 从 CHANGELOG.md 提取指定版本的说明。
 * 用法: node scripts/extract-release-notes.mjs v2026.12.06.1 [--output release-notes.md]
 */
export function extractReleaseNotes(changelog, version) {
  const tag = version.startsWith('v') ? version : `v${version}`;
  const lines = changelog.split(/\r?\n/);

  const start = lines.findIndex(
    (line) => line.trim() === `## [${tag}]` || line.trim().startsWith(`## [${tag}] `),
  );
  if (start === -1) {
    throw new Error(`CHANGELOG.md 中找不到版本 ${tag}`);
  }

  const body = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^## \[/.test(lines[i])) break;
    body.push(lines[i]);
  }

  const notes = body.join('\n').trim();
  return notes.length > 0 ? `${notes}\n` : '';
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const args = process.argv.slice(2);
  const version = args.find((arg) => !arg.startsWith('--'));

  if (!version || args.includes('--help')) {
    console.error('用法: node scripts/extract-release-notes.mjs <tag> [--output <file>]');
    process.exit(1);
  }

  const outputIndex = args.indexOf('--output');
  const outputPath = outputIndex >= 0 ? args[outputIndex + 1] : null;
  const changelog = fs.readFileSync('CHANGELOG.md', 'utf8');
  const notes = extractReleaseNotes(changelog, version);

  if (outputPath) {
    fs.writeFileSync(outputPath, notes);
    console.log(`已写入 ${outputPath}`);
  } else {
    process.stdout.write(notes);
  }
}
