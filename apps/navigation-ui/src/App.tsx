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
import { NavSection, type Section } from './NavSection';
import { invoke } from './rpc';
import type { NavData, NavGroup, NavLink } from './types';
import { errorMessage } from './utils';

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
  const [confirmLinkId, setConfirmLinkId] = useState<string | null>(null);
  const [layoutDialog, setLayoutDialog] = useState<NavGroup | null>(null);
  const [statuses, setStatuses] = useState<
    Record<string, { ok: boolean; latencyMs: number | null }>
  >({});
  const [checking, setChecking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragLinkRef = useRef<string | null>(null);
  const dragGroupRef = useRef<string | null>(null);
  const checkedOnceRef = useRef(false);
  const loadSeqRef = useRef(0);
  const searching = query.trim().length > 0;

  const reload = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const next = await invoke<NavData>('nav.state');
      // 快速连拖/删时只采纳最后一次请求，避免旧排序回滚
      if (seq !== loadSeqRef.current) return;
      setData({
        groups: next?.groups ?? [],
        links: next?.links ?? [],
      });
      setError('');
    } catch (loadError) {
      if (seq === loadSeqRef.current) setError(errorMessage(loadError));
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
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
    if (confirmLinkId !== link.id) {
      setConfirmLinkId(link.id);
      return;
    }
    setConfirmLinkId(null);
    try {
      await invoke('nav.deleteLink', { id: link.id });
      await reload();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  useEffect(() => {
    if (!confirmLinkId) return;
    const timer = setTimeout(() => setConfirmLinkId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmLinkId]);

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

  function onSectionDrop(
    event: DragEvent<HTMLElement>,
    sectionId: string | null,
    sectionLinks: NavLink[],
  ): void {
    const raw = event.dataTransfer.getData('text/plain');
    const isLink = raw.startsWith('link:') || dragLinkRef.current !== null;
    if (isLink) {
      void dropLink(event, sectionId, sectionLinks.length, sectionLinks);
    } else {
      void dropGroup(event, sectionId);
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
        {query.trim() && (
          <button
            data-testid="nav-clear-search"
            onClick={() => setQuery('')}
          >
            清除搜索
          </button>
        )}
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

      {error && (
        <p className="nav-error">
          {error}
          <button
            className="nav-error-retry"
            data-testid="nav-error-retry"
            onClick={() => void reload()}
          >
            重试
          </button>
        </p>
      )}

      {loading ? (
        <p className="nav-empty">正在加载…</p>
      ) : (
        <div className="nav-scroll">
          {sections.map((section) => {
            const group = section.id
              ? data.groups.find((item) => item.id === section.id) ?? null
              : null;
            return (
              <NavSection
                key={section.id ?? 'ungrouped'}
                section={section}
                group={group}
                searching={searching}
                statuses={statuses}
                checking={checking}
                confirmGroupId={confirmGroupId}
                confirmLinkId={confirmLinkId}
                onToggleCollapse={(target) => void toggleGroupCollapsed(target)}
                onAddLink={(groupId) => setLinkDialog({ link: null, groupId })}
                onEditLink={(link) =>
                  setLinkDialog({ link, groupId: link.groupId })
                }
                onEditGroup={(target) => setGroupDialog({ group: target })}
                onOpenLayout={(target) => setLayoutDialog(target)}
                onRemoveGroup={(target) => void removeGroup(target)}
                onOpenLink={(link) => void openLink(link)}
                onRemoveLink={(link) => void removeLink(link)}
                onGroupDragStart={startGroupDrag}
                onLinkDragStart={startLinkDrag}
                onDragEnd={clearDrag}
                onDragOver={allowDrop}
                onSectionDrop={onSectionDrop}
                onLinkDrop={dropLink}
              />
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
