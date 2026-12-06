import { LayoutGrid } from 'lucide-react';
import { EmptyState, PageHeader, StatusPill } from '../components/ui';
import { PluginFrame } from '../components/PluginFrame';
import type { PluginInfo } from '../types';

interface PluginsPageProps {
  uiPlugins: PluginInfo[];
  activePlugin: PluginInfo | undefined;
  onOpenSettings: () => void;
}

export function PluginsPage({
  uiPlugins,
  activePlugin,
  onOpenSettings,
}: PluginsPageProps) {
  if (uiPlugins.length === 0 || !activePlugin) {
    return (
      <div className="page plugins-page" data-testid="plugin-workspace">
        <PageHeader title="插件" subtitle="插件界面在独立源 iframe 中运行" />
        <EmptyState
          icon={<LayoutGrid size={22} />}
          title="没有启用的插件界面"
          description="在设置里启用带 UI 的插件后，会出现在左侧列表。"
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
        actions={<StatusPill tone="accent">UI 插件</StatusPill>}
      />
      <div className="plugin-workspace-body">
        <PluginFrame key={activePlugin.id} plugin={activePlugin} />
      </div>
    </div>
  );
}
