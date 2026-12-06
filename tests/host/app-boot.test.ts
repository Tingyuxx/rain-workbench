import { describe, expect, it } from 'vitest';
import { loadComposition } from '@workbench/app-boot';
import { parsePatch } from '@workbench/shared/bundle/patch';

describe('app boot', () => {
  it('loads enabled rows in order and skips disabled rows', async () => {
    const loaded: string[] = [];
    const layers = [
      parsePatch(`
- insert:
    - id: a
      name: plugin-a
    - id: b
      name: plugin-b
      disabled: true
`),
    ];

    const result = await loadComposition(layers, {
      canLoad: (row) =>
        row.name === 'plugin-a' || row.name === 'plugin-b',
      load: async (row) => {
        loaded.push(row.id);
      },
    });

    expect(loaded).toEqual(['a']);
    expect(result.skipped.map((row) => row.id)).toEqual(['b']);
  });

  it('reports missing plugin modules and continues', async () => {
    const layers = [
      parsePatch(`
- insert:
    - id: a
      name: missing-plugin
`),
    ];

    const result = await loadComposition(layers, {
      canLoad: () => false,
      load: async () => {},
    });

    expect(result.loaded).toEqual([]);
    expect(
      result.diagnostics.some(
        (item) =>
          item.level === 'error' &&
          item.message.includes('plugin module not found: missing-plugin'),
      ),
    ).toBe(true);
  });

  it('records loader failures and continues', async () => {
    const layers = [
      parsePatch(`
- insert:
    - id: a
      name: plugin-a
`),
    ];

    const result = await loadComposition(layers, {
      canLoad: () => true,
      load: async () => {
        throw new Error('missing service');
      },
    });

    expect(result.loaded).toEqual([]);
    expect(
      result.diagnostics.some(
        (item) =>
          item.level === 'error' && item.message.includes('missing service'),
      ),
    ).toBe(true);
  });
});
