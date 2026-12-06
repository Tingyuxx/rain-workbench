import { describe, expect, it } from 'vitest';
import {
  parsePatch,
  resolveComposition,
  resolveCompositionLayers,
  serializePatch,
  upsertOverride,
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

  it('appends an override when none exists and round-trips through YAML', () => {
    const entries = parsePatch(`
- insert:
    - id: ping
      name: plugin-ping
`);

    const updated = upsertOverride(entries, 'ping', { disabled: true });

    expect(resolveComposition([updated]).rows[0].disabled).toBe(true);
    expect(parsePatch(serializePatch(updated))).toEqual(updated);
  });

  it('updates the last matching override instead of appending', () => {
    const entries = parsePatch(`
- insert:
    - id: ping
      name: plugin-ping
- id: ping
  disabled: true
`);

    const updated = upsertOverride(entries, 'ping', { disabled: false });

    expect(updated.filter((entry) => !('insert' in entry))).toHaveLength(1);
    expect(resolveComposition([updated]).rows[0].disabled).toBe(false);
  });

  it('deduplicates a plugin shared by multiple bundle layers', () => {
    const first = parsePatch(`
- insert:
    - id: ping
      name: plugin-ping
      config: { greeting: a }
`);

    const second = parsePatch(`
- insert:
    - id: ping
      name: plugin-ping
      config: { greeting: b }
`);

    const result = resolveCompositionLayers([
      { source: 'bundle-a', entries: first },
      { source: 'bundle-b', entries: second },
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].config).toEqual({ greeting: 'a' });
    expect(result.references.ping).toEqual(['bundle-a', 'bundle-b']);
    expect(result.diagnostics).toEqual([]);
  });

  it('reports conflicting names for the same plugin id across layers', () => {
    const first = parsePatch(`
- insert:
    - id: ping
      name: plugin-a
`);

    const second = parsePatch(`
- insert:
    - id: ping
      name: plugin-b
`);

    const result = resolveCompositionLayers([
      { source: 'bundle-a', entries: first },
      { source: 'bundle-b', entries: second },
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe('plugin-a');
    expect(result.diagnostics[0].message).toContain('conflict');
  });

  it('carries ui contributions through resolution', () => {
    const result = resolveComposition([
      parsePatch(`
- insert:
    - id: demo
      name: plugin-demo-ui
      ui:
        entry: index.html
        title: 示例插件
`),
    ]);

    expect(result.rows[0].ui).toEqual({
      entry: 'index.html',
      title: '示例插件',
    });
  });

  it('carries ui method allowlist through resolution', () => {
    const result = resolveComposition([
      parsePatch(`
- insert:
    - id: notes-ui
      name: plugin-notes-ui
      ui:
        entry: index.html
        methods:
          - notes.list
          - notes.save
`),
    ]);

    expect(result.rows[0].ui?.methods).toEqual(['notes.list', 'notes.save']);
  });

  it('carries plugin kind through resolution', () => {
    const result = resolveComposition([
      parsePatch(`
- insert:
    - id: echo
      name: worker-echo
      kind: worker
`),
    ]);

    expect(result.rows[0].kind).toBe('worker');
  });
});
