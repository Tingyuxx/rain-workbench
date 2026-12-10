import { useEffect, useState } from 'react';
import {
  Package,
  Plug,
  RefreshCw,
  Save,
  Server,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { UpdateState } from '@workbench/shared/update/update';
import { pluginColor } from '../lib/plugin-color';
import { updateStatusText, updateTone } from '../lib/update';
import type {
  AiConfig,
  AiConfigPatch,
  BundleInfo,
  PluginInfo,
} from '../types';
import {
  Card,
  EmptyState,
  PageHeader,
  StatusPill,
  Switch,
  TextField,
} from '../components/ui';

interface SettingsPageProps {
  bundles: BundleInfo[];
  plugins: PluginInfo[];
  update: UpdateState | null;
  updateError: string;
  settingsNotice: string;
  hostStatus: string;
  onToggleBundle: (id: string, enabled: boolean) => void;
  onTogglePlugin: (id: string, enabled: boolean) => void;
  onUpdateAction: (action: 'check' | 'download' | 'install') => void;
  onRefresh: () => void;
  aiConfig: AiConfig | null;
  aiNotice: string;
  aiEnabled: boolean;
  onSaveAi: (patch: AiConfigPatch) => void;
  onTestAi: () => void;
}

export function SettingsPage({
  bundles,
  plugins,
  update,
  updateError,
  settingsNotice,
  hostStatus,
  onToggleBundle,
  onTogglePlugin,
  onUpdateAction,
  onRefresh,
  aiConfig,
  aiNotice,
  aiEnabled,
  onSaveAi,
  onTestAi,
}: SettingsPageProps) {
  const hostOnline = hostStatus.includes('已连接');

  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [aiTimeout, setAiTimeout] = useState('30000');

  useEffect(() => {
    if (!aiConfig) return;
    setAiBaseUrl(aiConfig.baseUrl);
    setAiModel(aiConfig.model);
    setAiTimeout(String(aiConfig.timeoutMs));
    setAiKey('');
  }, [aiConfig]);

  const submitAi = (): void => {
    const timeout = Number(aiTimeout);
    onSaveAi({
      baseUrl: aiBaseUrl.trim(),
      model: aiModel.trim(),
      timeoutMs: Number.isFinite(timeout) && timeout >= 5000 ? timeout : 30000,
      ...(aiKey.trim() ? { apiKey: aiKey.trim() } : {}),
    });
  };

  return (
    <div className="page settings-page">
      <PageHeader
        title="设置"
        subtitle="管理应用更新、功能包与插件"
        actions={
          <button className="btn secondary" onClick={onRefresh}>
            <RefreshCw size={15} />
            刷新
          </button>
        }
      />

      {settingsNotice && <p className="notice">{settingsNotice}</p>}

      <Card
        title="应用更新"
        extra={
          <span className="muted">
            当前版本{' '}
            <strong data-testid="update-version">
              {update?.currentVersion ?? '读取中'}
            </strong>
          </span>
        }
        className="update-card"
      >
        <div className="update-summary">
          <StatusPill tone={updateTone(update)}>
            <span data-testid="update-status">{updateStatusText(update)}</span>
          </StatusPill>
        </div>

        {update?.phase === 'downloading' && (
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={update.progress?.percent ?? 0}
          >
            <div
              className="progress-bar"
              style={{ width: `${update.progress?.percent ?? 0}%` }}
            />
          </div>
        )}

        <div className="button-row">
          <button
            className="btn primary"
            data-testid="update-check"
            onClick={() => onUpdateAction('check')}
            disabled={
              update?.phase === 'checking' ||
              update?.phase === 'downloading' ||
              update?.phase === 'downloaded'
            }
          >
            检查更新
          </button>
          {update?.phase === 'available' && (
            <button
              className="btn secondary"
              data-testid="update-download"
              onClick={() => onUpdateAction('download')}
            >
              下载更新
            </button>
          )}
          {update?.phase === 'downloaded' && (
            <button
              className="btn primary"
              data-testid="update-install"
              onClick={() => onUpdateAction('install')}
            >
              重启并安装
            </button>
          )}
        </div>

        {updateError && <p className="notice error">{updateError}</p>}
      </Card>

      <div className="settings-grid">
        <Card title="功能包" extra={`${bundles.length} 个`}>
          {bundles.length === 0 ? (
            <EmptyState
              icon={<Package size={20} />}
              title="未发现功能包"
              description="检查 bundles 目录后刷新。"
            />
          ) : (
            <div className="setting-list">
              {bundles.map((bundle) => (
                <div
                  key={bundle.id}
                  className="setting-row"
                  data-testid={`bundle-${bundle.id}`}
                >
                  <span
                    className="plugin-tile small"
                    style={{ background: pluginColor(bundle.id) }}
                  >
                    {bundle.name.slice(0, 1)}
                  </span>
                  <div className="setting-text">
                    <strong>{bundle.name}</strong>
                    <small>
                      {bundle.id} · {bundle.pluginCount} 个插件
                    </small>
                  </div>
                  <Switch
                    checked={bundle.enabled}
                    onChange={(checked) => onToggleBundle(bundle.id, checked)}
                    label={bundle.name}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="插件" extra={`${plugins.length} 个`}>
          {plugins.length === 0 ? (
            <EmptyState
              icon={<Plug size={20} />}
              title="没有启用中的插件"
              description="启用功能包后，插件会出现在这里。"
            />
          ) : (
            <div className="setting-list">
              {plugins.map((plugin) => (
                <div
                  key={plugin.id}
                  className="setting-row"
                  data-testid={`plugin-${plugin.id}`}
                >
                  <span
                    className="plugin-tile small"
                    style={{ background: pluginColor(plugin.id) }}
                  >
                    {plugin.id.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="setting-text">
                    <strong>{plugin.id}</strong>
                    <small>{plugin.name}</small>
                  </div>
                  {plugin.ui && <StatusPill tone="accent">UI</StatusPill>}
                  <Switch
                    checked={plugin.enabled}
                    onChange={(checked) => onTogglePlugin(plugin.id, checked)}
                    label={plugin.id}
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card
        title="AI 模型"
        extra={aiEnabled ? 'OpenAI 兼容' : '未启用'}
        className="ai-card"
      >
        {!aiEnabled ? (
          <EmptyState
            icon={<Sparkles size={20} />}
            title="AI 功能包未启用"
            description="在上方「功能包」中启用 AI 并重启后即可配置。"
          />
        ) : (
          <div className="ai-form">
            <TextField
              label="Base URL"
              value={aiBaseUrl}
              onChange={setAiBaseUrl}
              placeholder="https://api.deepseek.com/v1"
              testId="ai-base-url"
              hint="填到 /v1 级别，兼容 OpenAI 接口"
            />
            <TextField
              label="模型"
              value={aiModel}
              onChange={setAiModel}
              placeholder="deepseek-chat"
              testId="ai-model"
            />
            <TextField
              label="API Key"
              value={aiKey}
              onChange={setAiKey}
              type="password"
              placeholder={aiConfig?.hasKey ? '已配置，留空则不修改' : 'sk-...'}
              testId="ai-api-key"
            />
            <TextField
              label="超时（毫秒）"
              value={aiTimeout}
              onChange={setAiTimeout}
              placeholder="30000"
              testId="ai-timeout"
            />
            <div className="button-row">
              <button
                className="btn primary"
                data-testid="ai-save"
                onClick={submitAi}
              >
                <Save size={15} />
                保存
              </button>
              <button
                className="btn secondary"
                data-testid="ai-test"
                onClick={onTestAi}
              >
                <Zap size={15} />
                测试连接
              </button>
            </div>
            {aiNotice && (
              <p className="notice" data-testid="ai-notice">
                {aiNotice}
              </p>
            )}
          </div>
        )}
      </Card>

      <Card title="运行状态" extra="宿主与插件">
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

    </div>
  );
}
