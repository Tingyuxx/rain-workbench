import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { GroupDialog } from './GroupDialog';
import { GroupLayoutDialog } from './GroupLayoutDialog';
import { LinkDialog } from './LinkDialog';
import { invoke } from './rpc';
import type { NavData, NavGroup, NavLink } from './types';
import { displayTarget, errorMessage } from './utils';

interface Section {
  id: string | null;
  name: string;
  links: NavLink[];
}

interface LinkDialogState {
  link: NavLink | null;
  groupId: string | null;
}

export default function App() {
  const [data, setData] = useState<NavData>({ groups: [], links: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [linkDialog, setLinkDialog] = useState<LinkDialogState | null>(null);
  const [groupDialog, setGroupDialog] = useState<{ group: NavGroup | null } | null>(
    null,
  );
  const [confirmGroupId, setConfirmGroupId] = useState<string | null>(null);
  const [layoutDialog, setLayoutDialog] = useState<NavGroup | null>(null);
  const [statuses, setStatuses] = useState<
    Record<string, { ok: boolean; latencyMs: number | null }>
  >({});
  const [checking, setChecking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragLinkRef = useRef<string | null>(null);
  const dragGroupRef = useRef<string | null>(null);
  const checkedOnceRef = useRef(false);
  const searching = query.trim().length > 0;

  const reload = useCallback(async () => {
    try {
      const next = await invoke<NavData>('nav.state');
      setData({
        groups: next?.groups ?? [],
        links: next?.links ?? [],
      });
      setError('');
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const checkStatuses = useCallback(async (links: NavLink[]) => {
    if (links.length === 0) {
      setStatuses({});
      return;
    }
    setChecking(true);
    try {
      const result = await invoke<{
        results: Array<{ id: string; ok: boolean; latencyMs: number | null }>;
      }>('nav.checkLinks', { ids: links.map((link) => link.id) });
      const next: Record<
        string,
        { ok: boolean; latencyMs: number | null }
      > = {};
      for (const item of result?.results ?? []) {
        next[item.id] = { ok: item.ok, latencyMs: item.latencyMs };
      }
      setStatuses(next);
    } catch {
      // 状态检查失败不打断导航使用
    } finally {
      setChecking(false);
    }
  }, []);

  // 进入导航页后自动检查一次；之后由「刷新状态」手动触发
  useEffect(() => {
    if (loading || checkedOnceRef.current) return;
    checkedOnceRef.current = true;
    void checkStatuses(data.links);
  }, [loading, data.links, checkStatuses]);

  async function toggleGroupCollapsed(group: NavGroup): Promise<void> {
    try {
      await invoke('nav.setGroupLayout', {
        id: group.id,
        collapsed: !group.collapsed,
      });
      await reload();
    } catch (layoutError) {
      setError(errorMessage(layoutError));
    }
  }

  const sections = useMemo<Section[]>(() => {
    const keyword = query.trim().toLowerCase();
    const matches = (link: NavLink): boolean =>
      !keyword ||
      [link.title, link.url, link.description].some((value) =>
        value.toLowerCase().includes(keyword),
      );

    const links = data.links
      .filter(matches)
      .slice()
      .sort((a, b) => a.sort - b.sort);
    const list: Section[] = data.groups
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .map((group) => ({
        id: group.id,
        name: group.name,
        links: links.filter((link) => link.groupId === group.id),
      }));
    list.push({
      id: null,
      name: '未分组',
      links: links.filter((link) => link.groupId === null),
    });
    return keyword ? list.filter((section) => section.links.length > 0) : list;
  }, [data, query]);

  async function openLink(link: NavLink): Promise<void> {
    try {
      if (link.kind === 'web') {
        await invoke('nav.open', { url: link.url });
      } else {
        await invoke('nav.openPath', { path: link.url });
      }
    } catch (openError) {
      setError(errorMessage(openError));
    }
  }

  async function removeLink(link: NavLink): Promise<void> {
    try {
      await invoke('nav.deleteLink', { id: link.id });
      await reload();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  async function removeGroup(group: NavGroup): Promise<void> {
    if (confirmGroupId !== group.id) {
      setConfirmGroupId(group.id);
      return;
    }
    try {
      await invoke('nav.deleteGroup', { id: group.id });
      setConfirmGroupId(null);
      await reload();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  function clearDrag(): void {
    dragLinkRef.current = null;
    dragGroupRef.current = null;
    setDragging(false);
  }

  function startLinkDrag(event: DragEvent<HTMLElement>, link: NavLink): void {
    if (searching) return;
    dragLinkRef.current = link.id;
    setDragging(true);
    event.dataTransfer.setData('text/plain', `link:${link.id}`);
    event.dataTransfer.effectAllowed = 'move';
  }

  function startGroupDrag(event: DragEvent<HTMLElement>, groupId: string): void {
    if (searching) return;
    dragGroupRef.current = groupId;
    setDragging(true);
    event.dataTransfer.setData('text/plain', `group:${groupId}`);
    event.dataTransfer.effectAllowed = 'move';
  }

  function allowDrop(event: DragEvent<HTMLElement>): void {
    if (!dragLinkRef.current && !dragGroupRef.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function dragId(event: DragEvent<HTMLElement>, prefix: string): string | null {
    const raw = event.dataTransfer.getData('text/plain');
    // dataTransfer 有值但类型不符时视为无效拖拽，避免回退到另一种拖拽的 ref
    if (raw) return raw.startsWith(prefix) ? raw.slice(prefix.length) : null;
    return prefix === 'link:' ? dragLinkRef.current : dragGroupRef.current;
  }

  async function dropLink(
    event: DragEvent<HTMLElement>,
    groupId: string | null,
    index: number,
    sectionLinks: NavLink[],
  ): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const id = dragId(event, 'link:');
    const groupDrag = dragGroupRef.current !== null;
    clearDrag();
    if (!id || groupDrag) return;

    // 同一分组内向下拖时，移除自身会让目标索引前移一位
    const sourceIndex = sectionLinks.findIndex((link) => link.id === id);
    const target =
      sourceIndex !== -1 && sourceIndex < index ? index - 1 : index;
    try {
      await invoke('nav.moveLink', { id, groupId, index: target });
      await reload();
    } catch (dropError) {
      setError(errorMessage(dropError));
    }
  }

  async function dropGroup(
    event: DragEvent<HTMLElement>,
    targetId: string | null,
  ): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    const id = dragId(event, 'group:');
    const linkDrag = dragLinkRef.current !== null;
    clearDrag();
    if (!id || linkDrag || id === targetId) return;
    const order = data.groups
      .slice()
      .sort((a, b) => a.sort - b.sort)
      .map((group) => group.id)
      .filter((groupId) => groupId !== id);
    const targetIndex = targetId ? order.indexOf(targetId) : order.length;
    order.splice(targetIndex < 0 ? order.length : targetIndex, 0, id);
    try {
      await invoke('nav.reorderGroups', { ids: order });
      await reload();
    } catch (dropError) {
      setError(errorMessage(dropError));
    }
  }

  return (
    <div className={`nav-app${dragging ? ' dragging' : ''}`} data-testid="nav-app">
      <header className="nav-toolbar">
        <input
          className="nav-search"
          data-testid="nav-search"
          placeholder="搜索站点"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          className="nav-primary"
          data-testid="nav-add-link"
          onClick={() => setLinkDialog({ link: null, groupId: null })}
        >
          + 站点
        </button>
        <button
          data-testid="nav-add-group"
          onClick={() => setGroupDialog({ group: null })}
        >
          + 分组
        </button>
        <button
          data-testid="nav-check-status"
          onClick={() => void checkStatuses(data.links)}
          disabled={checking}
          title="检查站点是否在线"
        >
          {checking ? '检查中…' : '刷新状态'}
        </button>
      </header>

      {error && <p className="nav-error">{error}</p>}

      {loading ? (
        <p className="nav-empty">正在加载…</p>
      ) : (
        <div className="nav-scroll">
          {sections.map((section) => {
            const group = section.id
              ? data.groups.find((item) => item.id === section.id) ?? null
              : null;
            // 搜索时临时展开折叠分组，避免命中结果被藏起来
            const collapsed = !searching && group?.collapsed === true;
            const compact = group?.display === 'compact';
            return (
              <section
                key={section.id ?? 'ungrouped'}
                className={`nav-section${compact ? ' compact' : ''}${
                  collapsed ? ' collapsed' : ''
                }`}
                data-testid={`nav-section-${section.id ?? 'ungrouped'}`}
              >
                <header
                  className="nav-section-head"
                  draggable={Boolean(group) && !searching}
                  onDragStart={(event) =>
                    group && startGroupDrag(event, group.id)
                  }
                  onDragEnd={clearDrag}
                  onDragOver={allowDrop}
                  onDrop={(event) => {
                    const raw = event.dataTransfer.getData('text/plain');
                    const isLink =
                      raw.startsWith('link:') || dragLinkRef.current !== null;
                    if (isLink) {
                      void dropLink(
                        event,
                        section.id,
                        section.links.length,
                        section.links,
                      );
                    } else {
                      void dropGroup(event, section.id);
                    }
                  }}
                >
                  {group && (
                    <button
                      className="nav-collapse"
                      data-testid={`nav-collapse-${group.id}`}
                      aria-label={collapsed ? '展开分组' : '折叠分组'}
                      title={collapsed ? '展开分组' : '折叠分组'}
                      onClick={() => void toggleGroupCollapsed(group)}
                    >
                      {collapsed ? '▸' : '▾'}
                    </button>
                  )}
                  <h2>{section.name}</h2>
                  <span className="nav-count">{section.links.length}</span>
                  {group && (
                    <span
                      className="nav-section-actions"
                      draggable={false}
                      onDragStart={(event) => event.stopPropagation()}
                    >
                      <button
                        onClick={() =>
                          setLinkDialog({ link: null, groupId: group.id })
                        }
                      >
                        加站点
                      </button>
                      <button onClick={() => setGroupDialog({ group })}>
                        改名
                      </button>
                      <button
                        data-testid={`nav-group-layout-${group.id}`}
                        aria-label="分组设置"
                        title="分组设置"
                        onClick={() => setLayoutDialog(group)}
                      >
                        ⚙
                      </button>
                      <button
                        className="nav-danger"
                        onClick={() => void removeGroup(group)}
                      >
                        {confirmGroupId === group.id ? '确认删除' : '删除'}
                      </button>
                    </span>
                  )}
                </header>

                {!collapsed && (
                <div
                  className="nav-grid"
                  style={
                    group && group.columns > 0
                      ? {
                          gridTemplateColumns: `repeat(${group.columns}, minmax(0, 1fr))`,
                        }
                      : undefined
                  }
                  onDragOver={allowDrop}
                  onDrop={(event) =>
                    void dropLink(
                      event,
                      section.id,
                      section.links.length,
                      section.links,
                    )
                  }
                >
                  {section.links.map((link, index) => (
                    <article
                      key={link.id}
                      className="nav-card"
                      data-testid={`nav-card-${link.id}`}
                      draggable={!searching}
                      onDragStart={(event) => startLinkDrag(event, link)}
                      onDragEnd={clearDrag}
                      onDragOver={allowDrop}
                      onDrop={(event) =>
                        void dropLink(event, section.id, index, section.links)
                      }
                      onClick={() => void openLink(link)}
                      title={link.description || link.url}
                    >
                      <span className="nav-card-icon-wrap">
                        {link.icon ? (
                          <img
                            className="nav-card-icon"
                            src={link.icon}
                            alt=""
                          />
                        ) : (
                          <span className="nav-card-icon nav-icon-fallback">
                            {(link.title.trim()[0] ?? '?').toUpperCase()}
                          </span>
                        )}
                        {(statuses[link.id] || checking) && (
                          <span
                            className={`nav-status ${
                              statuses[link.id]
                                ? statuses[link.id]?.ok
                                  ? 'online'
                                  : 'offline'
                                : 'unknown'
                            }`}
                            title={
                              statuses[link.id]
                                ? link.kind === 'web'
                                  ? statuses[link.id]?.ok
                                    ? `在线 · ${statuses[link.id]?.latencyMs}ms`
                                    : '离线或不可达'
                                  : statuses[link.id]?.ok
                                    ? '路径存在'
                                    : '路径不存在'
                                : '检查中…'
                            }
                          />
                        )}
                      </span>
                      <span className="nav-card-body">
                        <strong>{link.title}</strong>
                        <small>
                          {link.description || displayTarget(link)}
                        </small>
                      </span>
                      <span className="nav-card-actions">
                        <button
                          aria-label="编辑"
                          title="编辑"
                          onClick={(event) => {
                            event.stopPropagation();
                            setLinkDialog({ link, groupId: link.groupId });
                          }}
                        >
                          ✎
                        </button>
                        <button
                          aria-label="删除"
                          title="删除"
                          className="nav-danger"
                          onClick={(event) => {
                            event.stopPropagation();
                            void removeLink(link);
                          }}
                        >
                          ×
                        </button>
                      </span>
                    </article>
                  ))}
                  {section.links.length === 0 && (
                    <p className="nav-section-empty">
                      {searching ? '没有匹配的站点' : '拖动站点到这里'}
                    </p>
                  )}
                </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {linkDialog && (
        <LinkDialog
          link={linkDialog.link}
          groups={data.groups}
          defaultGroupId={linkDialog.groupId}
          onClose={() => setLinkDialog(null)}
          onSaved={() => void reload()}
        />
      )}

      {groupDialog && (
        <GroupDialog
          group={groupDialog.group}
          onClose={() => setGroupDialog(null)}
          onSaved={() => void reload()}
        />
      )}

      {layoutDialog && (
        <GroupLayoutDialog
          group={layoutDialog}
          onClose={() => setLayoutDialog(null)}
          onSaved={() => void reload()}
        />
      )}
    </div>
  );
}
