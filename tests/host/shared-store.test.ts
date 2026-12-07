import type { Context } from 'cordis';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKernel, type KernelPluginConfig } from '@workbench/kernel';
import { SHARED_STORAGE_SERVICE, SharedStore } from '@workbench/storage';

const sqlite = process.getBuiltinModule(
  'node:sqlite',
) as typeof import('node:sqlite');

let root: string;
let dbPath: string;
let store: SharedStore;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-shared-'));
  dbPath = path.join(root, '_shared', 'storage.db');
  store = new SharedStore(dbPath);
});

afterEach(async () => {
  store.close();
  await fs.rm(root, { recursive: true, force: true });
});

describe('shared store', () => {
  it('sets, gets and deletes values', () => {
    expect(store.get('notes', 'a')).toBeUndefined();

    store.set('notes', 'a', { title: 'x', n: 1 });
    expect(store.get('notes', 'a')).toEqual({ title: 'x', n: 1 });

    expect(store.delete('notes', 'a')).toBe(true);
    expect(store.get('notes', 'a')).toBeUndefined();
    expect(store.delete('notes', 'a')).toBe(false);
  });

  it('isolates namespaces and lists with prefix', () => {
    store.set('a', 'k1', 1);
    store.set('a', 'k2', 2);
    store.set('b', 'k1', 3);

    expect(store.list('a').map((entry) => entry.key)).toEqual(['k1', 'k2']);
    expect(store.list('a', 'k1').map((entry) => entry.key)).toEqual(['k1']);
    expect(store.list('b')).toHaveLength(1);
  });

  it('round-trips JSON values', () => {
    const value = { arr: [1, 'two', null, true], nested: { ok: false } };
    store.set('demo', 'json', value);
    expect(store.get('demo', 'json')).toEqual(value);
  });

  it('persists across reopen', () => {
    store.set('demo', 'persist', 'yes');
    store.close();

    const reopened = new SharedStore(dbPath);
    try {
      expect(reopened.get('demo', 'persist')).toBe('yes');
    } finally {
      reopened.close();
    }
  });

  it('rejects invalid namespaces, keys and oversized values', () => {
    expect(() => store.get('a/b', 'k')).toThrow('非法命名空间');
    expect(() => store.set('demo', '', 1)).toThrow('非法键名');
    expect(() => store.set('demo', 'k', 'x'.repeat(1024 * 1024 + 10))).toThrow(
      '值过大',
    );
    expect(() => store.set('demo', 'k', undefined as never)).toThrow(
      '值不是合法 JSON',
    );
  });

  it('rejects non-finite numbers and circular values', () => {
    expect(() => store.set('demo', 'nan', Number.NaN)).toThrow('非有限数字');

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => store.set('demo', 'cycle', circular as never)).toThrow(
      '嵌套过深',
    );
  });

  it('handles special characters in keys', () => {
    const keys = ['a%b', 'a_b', "q'uote", 'path/with/slash'];
    for (const key of keys) store.set('demo', key, key);
    for (const key of keys) expect(store.get('demo', key)).toBe(key);

    expect(store.list('demo', 'a_').map((entry) => entry.key)).toEqual([
      'a_b',
    ]);
    expect(store.list('demo', 'a%').map((entry) => entry.key)).toEqual([
      'a%b',
    ]);
  });

  it('ignores corrupted stored values', () => {
    const raw = new sqlite.DatabaseSync(dbPath);
    try {
      raw
        .prepare(
          'INSERT INTO shared_kv (namespace, key, value, updated) VALUES (?, ?, ?, ?)',
        )
        .run('demo', 'bad', '{oops', '2020-01-01T00:00:00.000Z');
    } finally {
      raw.close();
    }

    expect(store.get('demo', 'bad')).toBeUndefined();
    expect(store.list('demo')).toEqual([]);
  });

  it('closes idempotently', () => {
    store.close();
    expect(() => store.close()).not.toThrow();
  });

  it('is exposed through the workbench.storage service', async () => {
    const kernel = await createKernel();
    try {
      await kernel.load({
        name: 'provider',
        apply(_ctx: Context, config: KernelPluginConfig) {
          config.provideService(SHARED_STORAGE_SERVICE, store);
        },
      });
      await kernel.load({
        name: 'consumer',
        apply(_ctx: Context, config: KernelPluginConfig) {
          config.register('shared.get', () => {
            const shared = config.getService(
              SHARED_STORAGE_SERVICE,
            ) as SharedStore;
            return shared.get('demo', 'service');
          });
        },
      });

      store.set('demo', 'service', 7);
      await expect(kernel.invoke('shared.get')).resolves.toBe(7);
    } finally {
      await kernel.dispose();
    }
  });
});
