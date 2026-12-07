import {
  CircleCheck,
  Clapperboard,
  Compass,
  Download,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  NotebookText,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  RefreshCw,
  Settings,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { UpdateState } from '@workbench/shared/update/update';
import {
  updateCompactText,
  updateTone,
  type UpdateTone,
} from '../lib/update';
import type { PluginInfo, Tab } from '../types';

const PLUGIN_NAV_ICONS: Record<string, LucideIcon> = {
  'notes-ui': NotebookText,
  'media-images': ImageIcon,
  'media-videos': Clapperboard,
  'navigation-ui': Compass,
};

interface SidebarProps {
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  uiPlugins: PluginInfo[];
  activePluginId: string | null;
  onSelectPlugin: (id: string) => void;
  onOpenPlugins: () => void;
  collapsed: boolean;
  onToggleSidebar: () => void;
  update: UpdateState | null;
  hostStatus: string;
  onOpenSettings: () => void;
}

function summaryIcon(tone: UpdateTone, phase: string | undefined) {
  if (tone === 'accent') return Download;
  if (tone === 'danger') return TriangleAlert;
  if (phase === 'not-available') return CircleCheck;
  return RefreshCw;
}

export function Sidebar({
  tab,
  onTabChange,
  uiPlugins,
  activePluginId,
  onSelectPlugin,
  onOpenPlugins,
  collapsed,
  onToggleSidebar,
  update,
  hostStatus,
  onOpenSettings,
}: SidebarProps) {
  const tone = updateTone(update);
  const summaryText = updateCompactText(update);
  const SummaryIcon = summaryIcon(tone, update?.phase);
  const hostOnline = hostStatus.includes('已连接');
  // 需要在主导航里直接出现入口的插件
  const sidebarPlugins = uiPlugins.filter(
    (plugin) => plugin.ui?.slot === 'sidebar',
  );
  const pluginsNavActive =
    tab === 'plugins' &&
    !sidebarPlugins.some((plugin) => plugin.id === activePluginId);

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
      <div className="sidebar-top">
        <div className="sidebar-brand">
          {!collapsed && <span className="sidebar-logo">听</span>}
          <div className="sidebar-brand-text">
            <strong>听雨工作台</strong>
            <small>个人工作台</small>
          </div>
        </div>
        <button
          className="sidebar-toggle"
          data-testid="sidebar-toggle"
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
          onClick={onToggleSidebar}
        >
          {collapsed ? (
            <PanelLeftOpen size={16} />
          ) : (
            <PanelLeftClose size={16} />
          )}
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        <button
          className={`nav-item${tab === 'workbench' ? ' active' : ''}`}
          data-testid="nav-workbench"
          title="工作台"
          onClick={() => onTabChange('workbench')}
        >
          <Home size={18} />
          <span className="nav-label">工作台</span>
        </button>
        {sidebarPlugins.map((plugin) => {
          const Icon = PLUGIN_NAV_ICONS[plugin.id] ?? Puzzle;
          const label = plugin.ui?.title ?? plugin.id;
          return (
            <button
              key={plugin.id}
              className={`nav-item${
                tab === 'plugins' && activePluginId === plugin.id
                  ? ' active'
                  : ''
              }`}
              data-testid={`nav-plugin-${plugin.id}`}
              title={label}
              onClick={() => onSelectPlugin(plugin.id)}
            >
              <Icon size={18} />
              <span className="nav-label">{label}</span>
            </button>
          );
        })}

        <button
          className={`nav-item${pluginsNavActive ? ' active' : ''}`}
          data-testid="nav-plugins"
          title="插件"
          onClick={onOpenPlugins}
        >
          <LayoutGrid size={18} />
          <span className="nav-label">插件</span>
        </button>
        <button
          className={`nav-item${tab === 'settings' ? ' active' : ''}`}
          data-testid="nav-settings"
          title="设置"
          onClick={() => onTabChange('settings')}
        >
          <Settings size={18} />
          <span className="nav-label">设置</span>
        </button>
      </nav>

      <div className="sidebar-bottom">
        <div className="sidebar-version">
          {update?.currentVersion ?? '读取版本…'}
        </div>
        <button
          className={`sidebar-update tone-${tone}`}
          title={summaryText}
          onClick={onOpenSettings}
        >
          <SummaryIcon size={14} />
          <span className="sidebar-update-text">{summaryText}</span>
        </button>
        <div className="sidebar-host" title={hostStatus}>
          <span className={`status-dot${hostOnline ? ' online' : ''}`} />
          <span className="sidebar-update-text">{hostStatus}</span>
        </div>
      </div>
    </aside>
  );
}
