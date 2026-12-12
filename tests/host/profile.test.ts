import { describe, expect, it } from 'vitest';
import {
  applyBundleMigration,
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

  it('maps legacy bundle ids through aliases', () => {
    const aliases = { 'media-poc': 'media' };
    const bundleIds = ['notes', 'media'];

    const enabled = JSON.stringify({
      workbench: { profile: { bundles: ['notes', 'media-poc'] } },
    });
    expect(parseProfileJson(enabled, bundleIds, aliases)).toEqual({
      bundles: ['notes', 'media'],
    });

    const disabled = JSON.stringify({
      workbench: { profile: { bundles: ['notes'] } },
    });
    expect(parseProfileJson(disabled, bundleIds, aliases)).toEqual({
      bundles: ['notes'],
    });

    const both = JSON.stringify({
      workbench: { profile: { bundles: ['media-poc', 'media'] } },
    });
    expect(parseProfileJson(both, bundleIds, aliases)).toEqual({
      bundles: ['media'],
    });

    // 不传别名时旧 id 仍按未知 id 过滤，确认兼容行为没有改变
    expect(parseProfileJson(enabled, bundleIds)).toEqual({ bundles: ['notes'] });
  });

  it('maps legacy bundle ids in the seen set', () => {
    const aliases = { 'media-poc': 'media' };
    const text = JSON.stringify({
      workbench: {
        profile: { bundles: ['notes'], seen: ['notes', 'media-poc'] },
      },
    });

    expect(parseProfileJson(text, ['notes', 'media'], aliases)).toEqual({
      bundles: ['notes'],
      seen: ['notes', 'media'],
    });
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

  it('auto-enables bundles that were never seen', () => {
    expect(applyBundleMigration({ bundles: ['a'] }, ['a', 'b'])).toEqual({
      bundles: ['a', 'b'],
      seen: ['a', 'b'],
    });
  });

  it('does not revive a bundle the user disabled after seeing it', () => {
    expect(
      applyBundleMigration({ bundles: ['a'], seen: ['a', 'b'] }, ['a', 'b']),
    ).toEqual({ bundles: ['a'], seen: ['a', 'b'] });
  });

  it('enables a newly added bundle while keeping the seen set', () => {
    expect(
      applyBundleMigration({ bundles: ['a'], seen: ['a'] }, ['a', 'b']),
    ).toEqual({ bundles: ['a', 'b'], seen: ['a', 'b'] });
  });

  it('round-trips the seen set through serialize and parse', () => {
    const profile = { bundles: ['a'], seen: ['a', 'b'] };

    expect(parseProfileJson(serializeProfile(profile), ['a', 'b'])).toEqual(
      profile,
    );
  });

  it('records a disabled bundle as seen', () => {
    expect(
      setBundleEnabled({ bundles: ['a', 'b'], seen: ['a', 'b'] }, 'b', false),
    ).toEqual({ bundles: ['a'], seen: ['a', 'b'] });
  });
});
