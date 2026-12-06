import {
  CircleCheck,
  Download,
  Home,
  LayoutGrid,
  RefreshCw,
  Settings,
  TriangleAlert,
} from 'lucide-react';
import type { UpdateState } from '@workbench/shared/update/update';
import { pluginColor } from '../lib/plugin-color';
import {
  updateCompactText,
  updateTone,
  type UpdateTone,
} from '../lib/update';
import type { PluginInfo, Tab } from '../types';

interface SidebarProps {
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  uiPlugins: PluginInfo[];
  activePluginId: string | null;
  onSelectPlugin: (id: string) => void;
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
  update,
  hostStatus,
  onOpenSettings,
}: SidebarProps) {
  const tone = updateTone(update);
  const summaryText = updateCompactText(update);
  const SummaryIcon = summaryIcon(tone, update?.phase);
  const hostOnline = hostStatus.includes('已连接');

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="sidebar-logo">听</span>
        <div>
          <strong>听雨工作台</strong>
          <small>个人工作台</small>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        <button
          className={`nav-item${tab === 'workbench' ? ' active' : ''}`}
          data-testid="nav-workbench"
          onClick={() => onTabChange('workbench')}
        >
          <Home size={18} />
          工作台
        </button>
        <button
          className={`nav-item${tab === 'plugins' ? ' active' : ''}`}
          data-testid="nav-plugins"
          onClick={() => onTabChange('plugins')}
        >
          <LayoutGrid size={18} />
          插件
        </button>
        <button
          className={`nav-item${tab === 'settings' ? ' active' : ''}`}
          data-testid="nav-settings"
          onClick={() => onTabChange('settings')}
        >
          <Settings size={18} />
          设置
        </button>
      </nav>

      <div className="sidebar-section">插件</div>
      <div className="sidebar-plugins">
        {uiPlugins.length === 0 ? (
          <p className="sidebar-hint">没有启用的插件界面</p>
        ) : (
          uiPlugins.map((plugin) => (
            <button
              key={plugin.id}
              className={`sidebar-plugin${
                tab === 'plugins' && activePluginId === plugin.id
                  ? ' active'
                  : ''
              }`}
              data-testid={`nav-plugin-${plugin.id}`}
              onClick={() => onSelectPlugin(plugin.id)}
            >
              <span
                className="plugin-tile"
                style={{ background: pluginColor(plugin.id) }}
              >
                {plugin.id.slice(0, 1).toUpperCase()}
              </span>
              <span className="plugin-name">
                {plugin.ui?.title ?? plugin.id}
              </span>
            </button>
          ))
        )}
      </div>

      <div className="sidebar-bottom">
        <div className="sidebar-version">
          {update?.currentVersion ?? '读取版本…'}
        </div>
        <button
          className={`sidebar-update tone-${tone}`}
          onClick={onOpenSettings}
        >
          <SummaryIcon size={14} />
          {summaryText}
        </button>
        <div className="sidebar-host">
          <span className={`status-dot${hostOnline ? ' online' : ''}`} />
          {hostStatus}
        </div>
      </div>
    </aside>
  );
}
