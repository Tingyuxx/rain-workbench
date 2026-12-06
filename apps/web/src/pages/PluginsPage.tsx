import { LayoutGrid } from 'lucide-react';
import { EmptyState, PageHeader, StatusPill } from '../components/ui';
import { PluginFrame } from '../components/PluginFrame';
import type { PluginInfo } from '../types';

interface PluginsPageProps {
  uiPlugins: PluginInfo[];
  activePlugin: PluginInfo | undefined;
  onSelectPlugin: (id: string) => void;
  onOpenSettings: () => void;
}

export function PluginsPage({
  uiPlugins,
  activePlugin,
  onSelectPlugin,
  onOpenSettings,
}: PluginsPageProps) {
  if (uiPlugins.length === 0 || !activePlugin) {
    return (
      <div className="page plugins-page" data-testid="plugin-workspace">
        <PageHeader title="插件" subtitle="插件界面在独立源 iframe 中运行" />
        <EmptyState
          icon={<LayoutGrid size={22} />}
          title="没有启用的插件界面"
          description="在设置里启用带 UI 的插件，或从工作台快捷入口打开。"
          action={
            <button className="btn primary" onClick={onOpenSettings}>
              去设置
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="page plugins-page" data-testid="plugin-workspace">
      <PageHeader
        title={activePlugin.ui?.title ?? activePlugin.name ?? activePlugin.id}
        subtitle={`${activePlugin.id} · 独立源 iframe`}
        actions={
          <>
            {uiPlugins.length > 1 && (
              <select
                className="plugin-switcher"
                data-testid="plugin-switcher"
                value={activePlugin.id}
                onChange={(event) => onSelectPlugin(event.target.value)}
              >
                {uiPlugins.map((plugin) => (
                  <option key={plugin.id} value={plugin.id}>
                    {plugin.ui?.title ?? plugin.id}
                  </option>
                ))}
              </select>
            )}
            <StatusPill tone="accent">UI 插件</StatusPill>
          </>
        }
      />
      <div className="plugin-workspace-body">
        <PluginFrame key={activePlugin.id} plugin={activePlugin} />
      </div>
    </div>
  );
}
