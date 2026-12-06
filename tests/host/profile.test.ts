import { describe, expect, it } from 'vitest';
import {
  createDefaultProfile,
  normalizeProfile,
  parseProfileJson,
  serializeProfile,
  setBundleEnabled,
} from '@workbench/shared/profile/profile';

describe('profile', () => {
  it('defaults to all discovered bundles', () => {
    expect(createDefaultProfile(['a', 'b'])).toEqual({ bundles: ['a', 'b'] });
  });

  it('parses only known bundle ids and falls back to all when missing', () => {
    const text = JSON.stringify({
      workbench: { profile: { bundles: ['a', 'unknown'] } },
    });

    expect(parseProfileJson(text, ['a', 'b'])).toEqual({ bundles: ['a'] });
    expect(parseProfileJson('{}', ['a', 'b'])).toEqual({ bundles: ['a', 'b'] });
  });

  it('enables and disables bundles without duplicates', () => {
    const profile = { bundles: ['a'] };

    expect(setBundleEnabled(profile, 'b', true)).toEqual({
      bundles: ['a', 'b'],
    });
    expect(setBundleEnabled(profile, 'a', true)).toEqual({ bundles: ['a'] });
    expect(setBundleEnabled(profile, 'a', false)).toEqual({ bundles: [] });
  });

  it('serializes a profile that parses back to the same selection', () => {
    const profile = normalizeProfile({ bundles: ['b'] }, ['a', 'b']);

    expect(parseProfileJson(serializeProfile(profile), ['a', 'b'])).toEqual(
      profile,
    );
  });
});
