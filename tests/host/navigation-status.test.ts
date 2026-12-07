import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkLinks } from '../../apps/desktop-host/src/navigation-status';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.WORKBENCH_DISABLE_SITE_CHECK;
});

describe('navigation status checks', () => {
  it('returns empty when disabled', async () => {
    process.env.WORKBENCH_DISABLE_SITE_CHECK = '1';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      checkLinks([{ id: 'a', url: 'https://a.example' }]),
    ).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips non-http urls and reports online latency', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const results = await checkLinks([
      { id: 'a', url: 'https://a.example' },
      { id: 'b', url: 'file:///etc/passwd' },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: 'a', ok: true });
    expect(typeof results[0].latencyMs).toBe('number');
  });

  it('falls back to GET when HEAD fails at network level', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') throw new Error('head blocked');
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await checkLinks([{ id: 'a', url: 'https://a.example' }]);

    expect(results[0]).toMatchObject({ id: 'a', ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('checks local paths by existence without network calls', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-nav-status-'));
    const existing = path.join(dir, 'exists.txt');
    await fs.writeFile(existing, 'x', 'utf8');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const results = await checkLinks([
      { id: 'a', url: existing, kind: 'file' },
      { id: 'b', url: path.join(dir, 'missing.txt'), kind: 'file' },
    ]);

    expect(results).toEqual([
      { id: 'a', ok: true, latencyMs: null },
      { id: 'b', ok: false, latencyMs: null },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('falls back to GET on 405 and reports offline when both fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === 'HEAD') return new Response(null, { status: 405 });
        return new Response(null, { status: 200 });
      }),
    );
    const fallback = await checkLinks([{ id: 'a', url: 'https://a.example' }]);
    expect(fallback[0]).toMatchObject({ id: 'a', ok: true });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const offline = await checkLinks([{ id: 'b', url: 'https://b.example' }]);
    expect(offline[0]).toMatchObject({ id: 'b', ok: false, latencyMs: null });
  });
});
