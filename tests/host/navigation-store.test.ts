import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NavigationStore } from '../../apps/desktop-host/src/navigation-store';

let dir: string;
let store: NavigationStore;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-nav-'));
  store = new NavigationStore(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function titlesOf(
  links: Array<{ groupId: string | null; sort: number; title: string }>,
  groupId: string | null,
): string[] {
  return links
    .filter((link) => link.groupId === groupId)
    .sort((a, b) => a.sort - b.sort)
    .map((link) => link.title);
}

describe('navigation store', () => {
  it('saves groups and links with sequential sort', async () => {
    const group = await store.saveGroup({ name: '常用' });
    const first = await store.saveLink({
      groupId: group.id,
      title: 'GitHub',
      url: 'https://github.com',
    });
    const second = await store.saveLink({
      title: '未分组站点',
      url: 'http://example.com',
    });

    const state = await store.state();
    expect(state.groups).toHaveLength(1);
    expect(first.sort).toBe(0);
    expect(second.sort).toBe(0);
    expect(second.groupId).toBeNull();
    expect(state.links).toHaveLength(2);
  });

  it('moves a link across groups at the requested index', async () => {
    const a = await store.saveGroup({ name: 'A' });
    const b = await store.saveGroup({ name: 'B' });
    await store.saveLink({ groupId: a.id, title: '1', url: 'https://one.example' });
    const two = await store.saveLink({
      groupId: a.id,
      title: '2',
      url: 'https://two.example',
    });
    await store.saveLink({ groupId: b.id, title: '3', url: 'https://three.example' });

    await store.moveLink({ id: two.id, groupId: b.id, index: 0 });

    const state = await store.state();
    expect(titlesOf(state.links, b.id)).toEqual(['2', '3']);
    expect(titlesOf(state.links, a.id)).toEqual(['1']);
  });

  it('keeps links when deleting their group', async () => {
    const group = await store.saveGroup({ name: '临时' });
    await store.saveLink({
      groupId: group.id,
      title: '保留',
      url: 'https://keep.example',
    });

    await store.deleteGroup(group.id);

    const state = await store.state();
    expect(state.groups).toHaveLength(0);
    expect(state.links[0]?.groupId).toBeNull();
  });

  it('supports local path links and defaults legacy links to web', async () => {
    const folder = await store.saveLink({
      kind: 'folder',
      title: 'Windows',
      url: 'C:\\Windows',
    });
    expect(folder.kind).toBe('folder');

    await expect(
      store.saveLink({ title: '坏网页', url: 'C:\\not-http' }),
    ).rejects.toThrow('http/https');
    await expect(
      store.saveLink({ kind: 'app', title: '空路径', url: ' ' }),
    ).rejects.toThrow('本地路径');
    await expect(
      store.saveLink({
        kind: 'app',
        title: '相对路径',
        url: 'relative\\app.exe',
      }),
    ).rejects.toThrow('绝对路径');
  });

  it('rejects non-http urls', async () => {
    await expect(
      store.saveLink({ title: '危险', url: 'file:///etc/passwd' }),
    ).rejects.toThrow('http/https');
    await expect(
      store.saveLink({ title: '脚本', url: 'javascript:alert(1)' }),
    ).rejects.toThrow('http/https');
  });

  it('reorders groups by id list', async () => {
    const a = await store.saveGroup({ name: 'A' });
    const b = await store.saveGroup({ name: 'B' });

    await store.reorderGroups([b.id, a.id]);

    const state = await store.state();
    expect(state.groups.map((group) => group.name)).toEqual(['B', 'A']);
  });

  it('moves a link within the same group with index clamping', async () => {
    const group = await store.saveGroup({ name: 'A' });
    await store.saveLink({ groupId: group.id, title: '1', url: 'https://one.example' });
    await store.saveLink({ groupId: group.id, title: '2', url: 'https://two.example' });
    const three = await store.saveLink({
      groupId: group.id,
      title: '3',
      url: 'https://three.example',
    });

    await store.moveLink({ id: three.id, groupId: group.id, index: 0 });
    expect(titlesOf((await store.state()).links, group.id)).toEqual([
      '3',
      '1',
      '2',
    ]);

    await store.moveLink({ id: three.id, groupId: group.id, index: 99 });
    expect(titlesOf((await store.state()).links, group.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
  });

  it('moves a link when its group changes through edit', async () => {
    const a = await store.saveGroup({ name: 'A' });
    const b = await store.saveGroup({ name: 'B' });
    const link = await store.saveLink({
      groupId: a.id,
      title: 'X',
      url: 'https://x.example',
    });
    await store.saveLink({ groupId: a.id, title: 'Y', url: 'https://y.example' });
    await store.saveLink({ groupId: b.id, title: 'Z', url: 'https://z.example' });

    await store.saveLink({
      id: link.id,
      groupId: b.id,
      title: 'X',
      url: 'https://x.example',
    });

    const state = await store.state();
    expect(titlesOf(state.links, b.id)).toEqual(['Z', 'X']);
    expect(titlesOf(state.links, a.id)).toEqual(['Y']);
  });

  it('keeps unlisted groups at the end when reordering', async () => {
    await store.saveGroup({ name: 'A' });
    await store.saveGroup({ name: 'B' });
    const c = await store.saveGroup({ name: 'C' });

    await store.reorderGroups([c.id]);

    expect((await store.state()).groups.map((group) => group.name)).toEqual([
      'C',
      'A',
      'B',
    ]);
  });

  it('refuses to overwrite a corrupted data file', async () => {
    const file = path.join(dir, 'data.json');
    await fs.writeFile(file, '{broken', 'utf8');

    const corrupted = new NavigationStore(dir);
    await expect(corrupted.state()).rejects.toThrow('导航数据读取失败');
    await expect(corrupted.saveGroup({ name: 'X' })).rejects.toThrow(
      '导航数据读取失败',
    );
    expect(await fs.readFile(file, 'utf8')).toBe('{broken');
  });

  it('applies default layout fields and updates them', async () => {
    const group = await store.saveGroup({ name: '布局' });
    expect(group).toMatchObject({
      columns: 0,
      display: 'card',
      collapsed: false,
    });

    const updated = await store.setGroupLayout({
      id: group.id,
      columns: 4,
      display: 'compact',
      collapsed: true,
    });
    expect(updated).toMatchObject({
      columns: 4,
      display: 'compact',
      collapsed: true,
    });

    const reloaded = new NavigationStore(dir);
    expect((await reloaded.state()).groups[0]).toMatchObject({
      columns: 4,
      display: 'compact',
      collapsed: true,
    });
  });

  it('ignores unsupported column values and rejects missing groups', async () => {
    const group = await store.saveGroup({ name: 'A' });

    const same = await store.setGroupLayout({ id: group.id, columns: 5 });
    expect(same.columns).toBe(0);

    await expect(
      store.setGroupLayout({ id: 'missing', columns: 2 }),
    ).rejects.toThrow('分组不存在');
  });

  it('fills layout defaults for legacy group records', async () => {
    await fs.writeFile(
      path.join(dir, 'data.json'),
      JSON.stringify({
        groups: [{ id: 'g1', name: '旧分组', sort: 0 }],
        links: [
          {
            id: 'l1',
            groupId: 'g1',
            title: '站',
            url: 'https://x.example',
            sort: 0,
          },
        ],
      }),
      'utf8',
    );

    const legacy = new NavigationStore(dir);
    const state = await legacy.state();
    expect(state.groups[0]).toMatchObject({
      columns: 0,
      display: 'card',
      collapsed: false,
    });
    expect(state.links[0]?.kind).toBe('web');
  });

  it('persists data across store instances', async () => {
    await store.saveGroup({ name: '持久化' });
    await store.saveLink({ title: '站', url: 'https://site.example' });

    const reloaded = new NavigationStore(dir);
    const state = await reloaded.state();
    expect(state.groups[0]?.name).toBe('持久化');
    expect(state.links[0]?.title).toBe('站');
  });

  it('refuses to load data containing invalid items instead of silently dropping them', async () => {
    await fs.writeFile(
      path.join(dir, 'data.json'),
      JSON.stringify({
        groups: [],
        links: [
          { id: 'ok', title: '正常', url: 'https://ok.example' },
          { id: 'bad', title: '坏项', url: 'javascript:alert(1)' },
        ],
      }),
      'utf8',
    );

    await expect(new NavigationStore(dir).state()).rejects.toThrow(
      '导航数据读取失败',
    );
  });
});
