import { describe, expect, it } from 'vitest';
import {
  parsePatch,
  resolveComposition,
} from '@workbench/shared/bundle/patch';

describe('bundle patch', () => {
  it('parses insert rows and applies same-layer overrides', () => {
    const entries = parsePatch(`
- insert:
    - id: ping
      name: "@workbench/plugin-ping"
      config: { greeting: hi }
    - name: "@workbench/plugin-files"
- id: ping
  disabled: true
`);

    const result = resolveComposition([entries]);

    expect(result.rows).toEqual([
      {
        id: 'ping',
        name: '@workbench/plugin-ping',
        config: { greeting: 'hi' },
        disabled: true,
      },
      {
        id: '@workbench/plugin-files',
        name: '@workbench/plugin-files',
        config: {},
        disabled: false,
      },
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  it('applies layers in order and replaces config entirely', () => {
    const bundle = parsePatch(`
- insert:
    - id: ping
      name: plugin-ping
      config: { greeting: hello, keep: true }
`);

    const userPatch = parsePatch(`
- id: ping
  config: { greeting: hi }
`);

    const result = resolveComposition([bundle, userPatch]);

    expect(result.rows[0].config).toEqual({ greeting: 'hi' });
  });

  it('warns and skips overrides for unknown ids', () => {
    const result = resolveComposition([
      parsePatch(`
- id: missing
  disabled: true
`),
    ]);

    expect(result.rows).toEqual([]);
    expect(result.diagnostics).toEqual([
      { level: 'warn', message: 'patch id not found: missing' },
    ]);
  });

  it('rejects duplicate ids inside inserts', () => {
    const result = resolveComposition([
      parsePatch(`
- insert:
    - id: ping
      name: plugin-a
    - id: ping
      name: plugin-b
`),
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe('plugin-a');
    expect(
      result.diagnostics.some(
        (item) => item.level === 'error' && item.message.includes('duplicate'),
      ),
    ).toBe(true);
  });
});
