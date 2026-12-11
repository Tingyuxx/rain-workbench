import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UPDATE_PREFERENCES,
  normalizeUpdatePreferences,
} from '@workbench/shared/update/update';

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
});
