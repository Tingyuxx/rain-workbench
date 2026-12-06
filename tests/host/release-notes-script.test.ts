import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('release notes script', () => {
  it('extracts a version section from CHANGELOG.md via CLI', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-notes-'));
    const changelog = [
      '# 更新日志',
      '',
      '## [v1] - 2026-12-06',
      '',
      '### 新增',
      '',
      '- hello',
      '',
    ].join('\n');

    fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog, 'utf8');

    const output = execFileSync(
      process.execPath,
      [path.resolve('scripts/extract-release-notes.mjs'), 'v1'],
      { cwd: dir, encoding: 'utf8' },
    );

    expect(output).toContain('- hello');
  });
});
