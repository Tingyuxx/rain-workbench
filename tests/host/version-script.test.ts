import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('version script', () => {
  it('prints a valid time-based version', () => {
    const output = execFileSync(
      process.execPath,
      ['scripts/next-version.mjs'],
      { encoding: 'utf8' },
    );

    const parsed = JSON.parse(output) as {
      display: string;
      tag: string;
      semver: string;
    };

    expect(parsed.display).toMatch(/^\d{4}\.\d{2}\.\d{2}\.\d+$/);
    expect(parsed.tag).toBe(`v${parsed.display}`);
    expect(parsed.semver).toMatch(/^\d{4}\.\d{1,2}\.\d{1,2}-\d+$/);
  });
});
