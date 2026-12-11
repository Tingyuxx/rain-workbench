import type { DragEvent } from 'react';
import type { NavGroup, NavLink } from './types';
import { displayTarget } from './utils';

export interface Section {
  id: string | null;
  name: string;
  links: NavLink[];
}

interface NavSectionProps {
  section: Section;
  group: NavGroup | null;
  searching: boolean;
  statuses: Record<string, { ok: boolean; latencyMs: number | null }>;
  checking: boolean;
  confirmGroupId: string | null;
  confirmLinkId: string | null;
  onToggleCollapse: (group: NavGroup) => void;
  onAddLink: (groupId: string) => void;
  onEditLink: (link: NavLink) => void;
  onEditGroup: (group: NavGroup) => void;
  onOpenLayout: (group: NavGroup) => void;
  onRemoveGroup: (group: NavGroup) => void;
  onOpenLink: (link: NavLink) => void;
  onRemoveLink: (link: NavLink) => void;
  onGroupDragStart: (event: DragEvent<HTMLElement>, groupId: string) => void;
  onLinkDragStart: (event: DragEvent<HTMLElement>, link: NavLink) => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onSectionDrop: (
    event: DragEvent<HTMLElement>,
    sectionId: string | null,
    sectionLinks: NavLink[],
  ) => void;
  onLinkDrop: (
    event: DragEvent<HTMLElement>,
    groupId: string | null,
    index: number,
    sectionLinks: NavLink[],
  ) => void;
}

export function NavSection({
  section,
  group,
  searching,
  statuses,
  checking,
  confirmGroupId,
  confirmLinkId,
  onToggleCollapse,
  onAddLink,
  onEditLink,
  onEditGroup,
  onOpenLayout,
  onRemoveGroup,
  onOpenLink,
  onRemoveLink,
  onGroupDragStart,
  onLinkDragStart,
  onDragEnd,
  onDragOver,
  onSectionDrop,
  onLinkDrop,
}: NavSectionProps) {
  // 搜索时临时展开折叠分组，避免命中结果被藏起来
  const collapsed = !searching && group?.collapsed === true;
  const compact = group?.display === 'compact';

  return (
    <section
      className={`nav-section${compact ? ' compact' : ''}${
        collapsed ? ' collapsed' : ''
      }`}
      data-testid={`nav-section-${section.id ?? 'ungrouped'}`}
    >
      <header
        className="nav-section-head"
        draggable={Boolean(group) && !searching}
        onDragStart={(event) => group && onGroupDragStart(event, group.id)}
        onDragEnd={onDragEnd}
        onDragOver={onDragOver}
        onDrop={(event) => onSectionDrop(event, section.id, section.links)}
      >
        {group && (
          <button
            className="nav-collapse"
            data-testid={`nav-collapse-${group.id}`}
            aria-label={collapsed ? '展开分组' : '折叠分组'}
            title={collapsed ? '展开分组' : '折叠分组'}
            onClick={() => onToggleCollapse(group)}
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
            <button onClick={() => onAddLink(group.id)}>加站点</button>
            <button onClick={() => onEditGroup(group)}>改名</button>
            <button
              data-testid={`nav-group-layout-${group.id}`}
              aria-label="分组设置"
              title="分组设置"
              onClick={() => onOpenLayout(group)}
            >
              ⚙
            </button>
            <button
              className="nav-danger"
              onClick={() => onRemoveGroup(group)}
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
          onDragOver={onDragOver}
          onDrop={(event) =>
            onLinkDrop(event, section.id, section.links.length, section.links)
          }
        >
          {section.links.map((link, index) => (
            <article
              key={link.id}
              className="nav-card"
              data-testid={`nav-card-${link.id}`}
              draggable={!searching}
              onDragStart={(event) => onLinkDragStart(event, link)}
              onDragEnd={onDragEnd}
              onDragOver={onDragOver}
              onDrop={(event) =>
                onLinkDrop(event, section.id, index, section.links)
              }
              onClick={() => onOpenLink(link)}
              onKeyDown={(event) => {
                // 卡片内编辑/删除按钮的回车不应顺带打开站点
                if (event.target !== event.currentTarget) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onOpenLink(link);
                }
              }}
              role="link"
              tabIndex={0}
              title={link.description || link.url}
            >
              <span className="nav-card-icon-wrap">
                {link.icon ? (
                  <img className="nav-card-icon" src={link.icon} alt="" />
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
                <small>{link.description || displayTarget(link)}</small>
              </span>
              <span className="nav-card-actions">
                <button
                  aria-label="编辑"
                  title="编辑"
                  onClick={(event) => {
                    event.stopPropagation();
                    onEditLink(link);
                  }}
                >
                  ✎
                </button>
                <button
                  aria-label={
                    confirmLinkId === link.id ? '确认删除站点' : '删除站点'
                  }
                  title={
                    confirmLinkId === link.id ? '再次点击确认删除' : '删除站点'
                  }
                  className={`nav-danger${
                    confirmLinkId === link.id ? ' confirming' : ''
                  }`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveLink(link);
                  }}
                >
                  {confirmLinkId === link.id ? '确认' : '×'}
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
}
