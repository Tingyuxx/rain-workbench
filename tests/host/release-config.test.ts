import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

describe('release configuration', () => {
  it('keeps runtime dependencies and configures the GitHub update feed', () => {
    const builder = parse(
      fs.readFileSync('electron-builder.yml', 'utf8'),
    ) as {
      files?: string[];
      publish?: { provider?: string; url?: string };
    };

    expect(builder.files ?? []).not.toContain('!node_modules/**/*');
    expect(builder.publish).toMatchObject({
      provider: 'generic',
      url: 'https://github.com/Tingyuxx/rain-workbench/releases/latest/download',
      channel: 'latest',
    });
  });

  it('disables implicit publishing and uploads latest.yml', () => {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };

    expect(pkg.scripts?.['package:win']).toContain('--publish never');
    expect(pkg.dependencies?.['electron-updater']).toBeTruthy();

    const release = fs.readFileSync(
      '.github/workflows/release.yml',
      'utf8',
    );
    expect(release).toContain('release/latest.yml');
    expect(release).toContain('app-update.yml');
    expect(release).toContain('fail_on_unmatched_files: true');
  });

  it('bundles the host yaml dependency instead of relying on node_modules', () => {
    const tsup = fs.readFileSync(
      'apps/desktop-host/tsup.config.ts',
      'utf8',
    );
    expect(tsup).toMatch(/noExternal:[^\n]*yaml/);
  });
});
