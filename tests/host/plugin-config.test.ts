import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginConfigStore } from '../../apps/desktop-host/src/plugin-config';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'workbench-plugin-config-'),
  );
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('plugin config store', () => {
  it('persists values across instances', async () => {
    const first = new PluginConfigStore(root);
    first.set('demo', 'theme', 'dark');
    expect(first.get('demo', 'theme')).toBe('dark');
    await first.flush();

    const second = new PluginConfigStore(root);
    expect(second.get('demo', 'theme')).toBe('dark');
    expect(second.get('demo')).toEqual({ theme: 'dark' });

    const file = path.join(root, 'demo', 'config.json');
    expect(await fs.readFile(file, 'utf8')).toContain('"theme": "dark"');
  });

  it('falls back to empty config for corrupted files', async () => {
    await fs.mkdir(path.join(root, 'demo'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'demo', 'config.json'),
      '{ not json',
      'utf8',
    );

    const store = new PluginConfigStore(root);
    expect(store.get('demo')).toEqual({});
    store.set('demo', 'ok', true);
    await store.flush();

    const reloaded = new PluginConfigStore(root);
    expect(reloaded.get('demo', 'ok')).toBe(true);
  });

  it('drops unsafe keys from loaded config', async () => {
    await fs.mkdir(path.join(root, 'demo'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'demo', 'config.json'),
      '{"__proto__":{"bad":1},"ok":1}',
      'utf8',
    );

    const store = new PluginConfigStore(root);
    expect(store.get('demo')).toEqual({ ok: 1 });
  });

  it('rejects unsafe config keys on write', () => {
    const store = new PluginConfigStore(root);
    expect(() => store.set('demo', '__proto__', { bad: true })).toThrow(
      '不支持的配置键',
    );
    expect(store.get('demo', '__proto__')).toBeUndefined();
  });

  it('does not leave temporary files behind', async () => {
    const store = new PluginConfigStore(root);
    store.set('demo', 'a', 1);
    await store.flush();

    const entries = await fs.readdir(path.join(root, 'demo'));
    expect(entries.some((name) => name.endsWith('.tmp'))).toBe(false);
  });

  it('service get/set delegates to the store', async () => {
    const store = new PluginConfigStore(root);
    const service = store.service('demo');
    service.set('k', 'v');
    expect(service.get('k')).toBe('v');
    expect(service.get()).toEqual({ k: 'v' });
    await store.flush();
  });

  it('persists automatically after the debounce without an explicit flush', async () => {
    const store = new PluginConfigStore(root);
    store.set('demo', 'auto', true);

    const file = path.join(root, 'demo', 'config.json');
    await expect
      .poll(
        async () => {
          try {
            return await fs.readFile(file, 'utf8');
          } catch {
            return '';
          }
        },
        { timeout: 3_000 },
      )
      .toContain('"auto": true');

    const reloaded = new PluginConfigStore(root);
    expect(reloaded.get('demo', 'auto')).toBe(true);
  });

  it('serializes writes and keeps the latest values', async () => {
    const store = new PluginConfigStore(root);
    store.set('demo', 'a', 1);
    await store.flush();
    store.set('demo', 'b', 2);
    await store.flush();

    const reloaded = new PluginConfigStore(root);
    expect(reloaded.get('demo')).toEqual({ a: 1, b: 2 });
  });
});
