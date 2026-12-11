import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_PREFERENCES,
  normalizeUpdatePreferences,
} from '@workbench/shared/update/update';
import { buildMirrorUrl } from '../../apps/desktop/src/main/update/update-types';

describe('update preferences', () => {
  it('defaults download segments and clamps invalid values', () => {
    expect(DEFAULT_UPDATE_PREFERENCES.downloadSegments).toBe(4);
    expect(normalizeUpdatePreferences({}).downloadSegments).toBe(4);
    expect(normalizeUpdatePreferences({ downloadSegments: 1 }).downloadSegments).toBe(1);
    expect(normalizeUpdatePreferences({ downloadSegments: 8 }).downloadSegments).toBe(8);
    expect(normalizeUpdatePreferences({ downloadSegments: 0 }).downloadSegments).toBe(1);
    expect(normalizeUpdatePreferences({ downloadSegments: 99 }).downloadSegments).toBe(8);
    expect(
      normalizeUpdatePreferences({ downloadSegments: 'many' }).downloadSegments,
    ).toBe(4);
  });

  it('only keeps https download mirrors', () => {
    expect(DEFAULT_UPDATE_PREFERENCES.downloadMirror).toBeNull();
    expect(
      normalizeUpdatePreferences({
        downloadMirror: '  https://mirror.example/proxy/  ',
      }).downloadMirror,
    ).toBe('https://mirror.example/proxy/');
    expect(
      normalizeUpdatePreferences({ downloadMirror: 'http://mirror.example' })
        .downloadMirror,
    ).toBeNull();
    expect(
      normalizeUpdatePreferences({ downloadMirror: 'not a url' })
        .downloadMirror,
    ).toBeNull();
  });

  it('builds mirror urls without duplicate slashes', () => {
    expect(
      buildMirrorUrl('https://mirror.example/proxy/', 'https://github.com/a/b'),
    ).toBe('https://mirror.example/proxy/https://github.com/a/b');
    expect(
      buildMirrorUrl('https://mirror.example/proxy', 'https://github.com/a/b'),
    ).toBe('https://mirror.example/proxy/https://github.com/a/b');
  });
});
