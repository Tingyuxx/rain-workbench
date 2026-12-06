import {
  ArrowRight,
  Package,
  Plug,
  Puzzle,
  RefreshCw,
  Server,
} from 'lucide-react';
import type { UpdateState } from '@workbench/shared/update/update';
import { pluginColor } from '../lib/plugin-color';
import {
  updateCompactText,
  updateStatusText,
  updateTone,
} from '../lib/update';
import type { BundleInfo, PluginInfo } from '../types';
import { Card, EmptyState, PageHeader, StatusPill } from '../components/ui';

interface WorkbenchPageProps {
  uiPlugins: PluginInfo[];
  bundles: BundleInfo[];
  plugins: PluginInfo[];
  hostStatus: string;
  update: UpdateState | null;
  onOpenPlugin: (id: string) => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了，听雨';
  if (hour < 12) return '早上好，听雨';
  if (hour < 18) return '下午好，听雨';
  return '晚上好，听雨';
}

export function WorkbenchPage({
  uiPlugins,
  bundles,
  plugins,
  hostStatus,
  update,
  onOpenPlugin,
  onOpenSettings,
  onRefresh,
}: WorkbenchPageProps) {
  const hostOnline = hostStatus.includes('已连接');

  return (
    <div className="page workbench-page" data-testid="workbench-home">
      <PageHeader
        title={greeting()}
        subtitle="今天想从哪件事开始？"
        actions={
          <button className="btn secondary" onClick={onRefresh}>
            <RefreshCw size={15} />
            刷新
          </button>
        }
      />

      <div className="workbench-grid">
        <Card title="快捷入口" extra="常用插件" className="quick-panel">
          {uiPlugins.length === 0 ? (
            <EmptyState
              icon={<Puzzle size={22} />}
              title="还没有可用的插件界面"
              description="在设置里启用带 UI 的插件后，会出现在这里。"
              action={
                <button className="btn primary" onClick={onOpenSettings}>
                  去设置
                </button>
              }
            />
          ) : (
            <div className="quick-grid">
              {uiPlugins.map((plugin) => (
                <button
                  key={plugin.id}
                  className="quick-card"
                  data-testid={`quick-plugin-${plugin.id}`}
                  onClick={() => onOpenPlugin(plugin.id)}
                >
                  <span
                    className="plugin-tile"
                    style={{ background: pluginColor(plugin.id) }}
                  >
                    {plugin.id.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="quick-text">
                    <strong>{plugin.ui?.title ?? plugin.id}</strong>
                    <small>{plugin.id}</small>
                  </span>
                  <ArrowRight size={16} className="quick-arrow" />
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card title="运行状态" extra="实时" className="status-panel">
          <div className="status-list">
            <div className="status-row">
              <span>
                <Server size={15} />
                宿主进程
              </span>
              <StatusPill tone={hostOnline ? 'success' : 'warning'}>
                {hostStatus}
              </StatusPill>
            </div>
            <div className="status-row" title={updateStatusText(update)}>
              <span>
                <RefreshCw size={15} />
                应用更新
              </span>
              <StatusPill tone={updateTone(update)}>
                {updateCompactText(update)}
              </StatusPill>
            </div>
            <div className="status-row">
              <span>
                <Package size={15} />
                功能包
              </span>
              <strong>{bundles.length}</strong>
            </div>
            <div className="status-row">
              <span>
                <Plug size={15} />
                插件
              </span>
              <strong>{plugins.length}</strong>
            </div>
          </div>
        </Card>

        <Card title="插件概览" extra={`${plugins.length} 个`} className="overview-panel">
          {plugins.length === 0 ? (
            <EmptyState
              icon={<Plug size={22} />}
              title="没有启用中的插件"
              description="在设置里启用功能包和插件后，这里会显示清单。"
            />
          ) : (
            <div className="overview-list">
              {plugins.map((plugin) => (
                <div key={plugin.id} className="overview-row">
                  <span
                    className="plugin-tile small"
                    style={{ background: pluginColor(plugin.id) }}
                  >
                    {plugin.id.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="overview-text">
                    <strong>{plugin.ui?.title ?? plugin.id}</strong>
                    <small>{plugin.name}</small>
                  </div>
                  {plugin.ui ? (
                    <StatusPill tone="accent">UI</StatusPill>
                  ) : null}
                  <StatusPill tone={plugin.enabled ? 'success' : 'neutral'}>
                    {plugin.enabled ? '已启用' : '已禁用'}
                  </StatusPill>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
