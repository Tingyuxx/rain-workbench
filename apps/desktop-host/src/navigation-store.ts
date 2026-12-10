import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { JsonStore } from '@workbench/storage';

export interface NavGroup {
  id: string;
  name: string;
  sort: number;
  /** 0 = 自适应列数 */
  columns: number;
  display: 'card' | 'compact';
  collapsed: boolean;
}

export type NavLinkKind = 'web' | 'app' | 'folder' | 'file';

export interface NavLink {
  id: string;
  groupId: string | null;
  kind: NavLinkKind;
  title: string;
  /** web 为 http(s) 网址，其余类型为本地绝对路径 */
  url: string;
  description: string;
  icon: string | null;
  sort: number;
}

export interface NavData {
  groups: NavGroup[];
  links: NavLink[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function parseGroup(value: unknown): NavGroup | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  const columns = typeof value.columns === 'number' ? value.columns : 0;
  return {
    id: value.id,
    name: value.name.slice(0, 40),
    sort: typeof value.sort === 'number' ? value.sort : 0,
    columns: [0, 2, 3, 4, 6].includes(columns) ? columns : 0,
    display: value.display === 'compact' ? 'compact' : 'card',
    collapsed: value.collapsed === true,
  };
}

function isLocalKind(value: unknown): value is NavLinkKind {
  return value === 'app' || value === 'folder' || value === 'file';
}

function parseLink(value: unknown): NavLink | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.title !== 'string') {
    return null;
  }
  const kind: NavLinkKind = isLocalKind(value.kind) ? value.kind : 'web';
  if (typeof value.url !== 'string' || value.url.length === 0) return null;
  if (kind === 'web' && !isHttpUrl(value.url)) return null;
  return {
    id: value.id,
    groupId: typeof value.groupId === 'string' ? value.groupId : null,
    kind,
    title: value.title.slice(0, 100),
    url: value.url,
    description:
      typeof value.description === 'string' ? value.description.slice(0, 200) : '',
    icon: typeof value.icon === 'string' ? value.icon : null,
    sort: typeof value.sort === 'number' ? value.sort : 0,
  };
}

function parseData(value: unknown): NavData | undefined {
  if (!isRecord(value)) return undefined;
  const rawGroups = Array.isArray(value.groups) ? value.groups : [];
  const rawLinks = Array.isArray(value.links) ? value.links : [];
  const groups = rawGroups
    .map(parseGroup)
    .filter((item): item is NavGroup => item !== null);
  const links = rawLinks
    .map(parseLink)
    .filter((item): item is NavLink => item !== null);
  // 有非法项时按损坏处理，拒绝加载以免下一次写入把被丢弃的项永久删掉
  if (groups.length !== rawGroups.length || links.length !== rawLinks.length) {
    return undefined;
  }
  return { groups, links };
}

function nextSort(items: Array<{ sort: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.sort + 1), 0);
}

function renumber(items: NavLink[]): void {
  items
    .slice()
    .sort((a, b) => a.sort - b.sort)
    .forEach((item, index) => {
      item.sort = index;
    });
}

export class NavigationStore {
  private readonly json: JsonStore<NavData>;
  private data: NavData | null = null;

  constructor(dataDir: string) {
    this.json = new JsonStore(path.join(dataDir, 'data.json'), parseData);
  }

  private load(): NavData {
    if (!this.data) {
      const result = this.json.readSync();
      if (result.error) {
        // 文件损坏或读取失败时拒绝覆盖，避免下一次写入把原数据冲掉
        throw new Error(
          `导航数据读取失败，请检查 data.json：${
            result.error instanceof Error
              ? result.error.message
              : String(result.error)
          }`,
        );
      }
      this.data = result.value ?? { groups: [], links: [] };
    }
    return this.data;
  }

  private async persist(): Promise<void> {
    await this.json.write(this.load());
  }

  async state(): Promise<NavData> {
    const data = this.load();
    return {
      groups: [...data.groups].sort((a, b) => a.sort - b.sort),
      links: [...data.links].sort((a, b) => a.sort - b.sort),
    };
  }

  async saveGroup(input: { id?: string; name: string }): Promise<NavGroup> {
    const data = this.load();
    const name = input.name.trim();
    if (!name) throw new Error('分组名称不能为空');

    if (input.id) {
      const existing = data.groups.find((group) => group.id === input.id);
      if (!existing) throw new Error('分组不存在');
      existing.name = name.slice(0, 40);
      await this.persist();
      return { ...existing };
    }

    const group: NavGroup = {
      id: randomUUID(),
      name: name.slice(0, 40),
      sort: nextSort(data.groups),
      columns: 0,
      display: 'card',
      collapsed: false,
    };
    data.groups.push(group);
    await this.persist();
    return { ...group };
  }

  async setGroupLayout(input: {
    id: string;
    columns?: number;
    display?: 'card' | 'compact';
    collapsed?: boolean;
  }): Promise<NavGroup> {
    const data = this.load();
    const group = data.groups.find((item) => item.id === input.id);
    if (!group) throw new Error('分组不存在');

    if (input.columns !== undefined) {
      group.columns = [0, 2, 3, 4, 6].includes(input.columns)
        ? input.columns
        : group.columns;
    }
    if (input.display !== undefined) group.display = input.display;
    if (input.collapsed !== undefined) group.collapsed = input.collapsed;

    await this.persist();
    return { ...group };
  }

  async deleteGroup(id: string): Promise<void> {
    const data = this.load();
    if (!data.groups.some((group) => group.id === id)) return;
    data.groups = data.groups.filter((group) => group.id !== id);
    // 删除分组不删链接，组内链接转为未分组
    for (const link of data.links) {
      if (link.groupId === id) link.groupId = null;
    }
    renumber(data.links.filter((link) => link.groupId === null));
    await this.persist();
  }

  async saveLink(input: {
    id?: string;
    groupId?: string | null;
    kind?: NavLinkKind;
    title: string;
    url: string;
    description?: string;
    icon?: string | null;
  }): Promise<NavLink> {
    const data = this.load();
    const title = input.title.trim();
    if (!title) throw new Error('标题不能为空');

    const kind: NavLinkKind = input.kind ?? 'web';
    if (kind === 'web' && !isHttpUrl(input.url)) {
      throw new Error('仅支持 http/https 网址');
    }
    if (kind !== 'web') {
      const target = input.url.trim();
      if (!target) throw new Error('请选择本地路径');
      if (!path.isAbsolute(target)) {
        throw new Error('本地路径必须是绝对路径');
      }
    }

    const groupId = input.groupId ?? null;
    if (groupId && !data.groups.some((group) => group.id === groupId)) {
      throw new Error('分组不存在');
    }

    if (input.id) {
      const existing = data.links.find((link) => link.id === input.id);
      if (!existing) throw new Error('链接不存在');
      const moved = existing.groupId !== groupId;
      existing.groupId = groupId;
      existing.kind = kind;
      existing.title = title.slice(0, 100);
      existing.url = input.url;
      existing.description = (input.description ?? '').slice(0, 200);
      if (input.icon !== undefined) existing.icon = input.icon;
      if (moved) {
        existing.sort = nextSort(data.links.filter((link) => link.groupId === groupId));
        renumber(
          data.links.filter(
            (link) => link.groupId === groupId && link.id !== existing.id,
          ),
        );
        renumber(
          data.links.filter((link) => link.groupId !== groupId && link.id !== existing.id),
        );
      }
      await this.persist();
      return { ...existing };
    }

    const link: NavLink = {
      id: randomUUID(),
      groupId,
      kind,
      title: title.slice(0, 100),
      url: input.url,
      description: (input.description ?? '').slice(0, 200),
      icon: input.icon ?? null,
      sort: nextSort(data.links.filter((item) => item.groupId === groupId)),
    };
    data.links.push(link);
    await this.persist();
    return { ...link };
  }

  async deleteLink(id: string): Promise<void> {
    const data = this.load();
    const link = data.links.find((item) => item.id === id);
    if (!link) return;
    data.links = data.links.filter((item) => item.id !== id);
    renumber(data.links.filter((item) => item.groupId === link.groupId));
    await this.persist();
  }

  async reorderGroups(ids: string[]): Promise<void> {
    const data = this.load();
    const rank = new Map(ids.map((id, index) => [id, index]));
    data.groups = data.groups
      .slice()
      .sort((a, b) => {
        const left = rank.get(a.id) ?? ids.length + a.sort;
        const right = rank.get(b.id) ?? ids.length + b.sort;
        return left - right;
      })
      .map((group, index) => ({ ...group, sort: index }));
    await this.persist();
  }

  async moveLink(input: {
    id: string;
    groupId: string | null;
    index: number;
  }): Promise<void> {
    const data = this.load();
    const link = data.links.find((item) => item.id === input.id);
    if (!link) throw new Error('链接不存在');
    if (
      input.groupId !== null &&
      !data.groups.some((group) => group.id === input.groupId)
    ) {
      throw new Error('分组不存在');
    }

    const oldGroup = link.groupId;
    link.groupId = input.groupId;
    const target = data.links
      .filter((item) => item.groupId === input.groupId)
      .sort((a, b) => a.sort - b.sort);
    const siblings = target.filter((item) => item.id !== link.id);
    const index = Math.max(0, Math.min(input.index, siblings.length));
    siblings.splice(index, 0, link);
    siblings.forEach((item, order) => {
      item.sort = order;
    });

    if (oldGroup !== input.groupId) {
      renumber(data.links.filter((item) => item.groupId === oldGroup));
    }
    await this.persist();
  }
}
