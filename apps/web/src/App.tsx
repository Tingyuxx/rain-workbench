import { lazy, Suspense, useEffect, useState } from 'react';
import type {
  UpdatePreferences,
  UpdateState,
} from '@workbench/shared/update/update';
import { UpdateBanner } from './components/UpdateBanner';
import { Sidebar } from './components/Sidebar';
import { WindowControls } from './components/WindowControls';
import { AiPage } from './pages/AiPage';
import { PluginsPage } from './pages/PluginsPage';
import { SettingsPage } from './pages/SettingsPage';
import { WorkbenchPage } from './pages/WorkbenchPage';
import type {
  AiConfig,
  AiConfigPatch,
  BundleInfo,
  PluginInfo,
  RpcResult,
  Tab,
} from './types';

const BackupOverviewPage = lazy(() =>
  import('./pages/BackupOverviewPage').then((module) => ({
    default: module.BackupOverviewPage,
  })),
);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [tab, setTab] = useState<Tab>('workbench');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('workbench.sidebar.collapsed') === '1',
  );
  const [hostStatus, setHostStatus] = useState('连接检查中');
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [activePluginId, setActivePluginId] = useState<string | null>(null);
  const [pluginsVisited, setPluginsVisited] = useState(false);
  const [aiVisited, setAiVisited] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [aiConfig, setAiConfig] = useState<AiConfig | null>(null);
  const [aiNotice, setAiNotice] = useState('');
  const [aiError, setAiError] = useState('');
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [updateError, setUpdateError] = useState('');

  async function invoke<T>(
    method: string,
    params?: unknown,
  ): Promise<T | undefined> {
    if (!window.workbench) {
      setSettingsError('preload 未加载');
      return undefined;
    }

    try {
      const response = (await window.workbench.invoke(
        method,
        params,
      )) as RpcResult<T>;
      if (response.error) {
        setSettingsError(response.error.message ?? '调用失败');
        return undefined;
      }
      setSettingsError('');
      return response.result;
    } catch (error) {
      setSettingsError(errorMessage(error));
      return undefined;
    }
  }

  async function refreshSettings(): Promise<void> {
    const bundleResult = await invoke<{ bundles: BundleInfo[] }>('bundle.list');
    if (bundleResult) {
      setBundles(bundleResult.bundles);
      if (bundleResult.bundles.some((bundle) => bundle.id === 'ai' && bundle.enabled)) {
        await loadAi();
      }
    }

    const pluginResult = await invoke<{ plugins: PluginInfo[] }>('plugin.list');
    if (pluginResult) setPlugins(pluginResult.plugins);
  }

  async function callAi<T>(
    method: string,
    params?: unknown,
  ): Promise<T | undefined> {
    if (!window.workbench) {
      setAiError('preload 未加载');
      return undefined;
    }
    try {
      const response = (await window.workbench.invoke(
        method,
        params,
      )) as RpcResult<T>;
      if (response.error) {
        setAiNotice('');
        setAiError(response.error.message ?? '调用失败');
        return undefined;
      }
      setAiError('');
      return response.result;
    } catch (error) {
      setAiNotice('');
      setAiError(errorMessage(error));
      return undefined;
    }
  }

  async function loadAi(): Promise<void> {
    if (!window.workbench) return;
    try {
      const response = (await window.workbench.invoke(
        'ai.getConfig',
      )) as RpcResult<AiConfig>;
      if (response.error) {
        setAiError(response.error.message ?? '读取 AI 配置失败');
        return;
      }
      if (response.result) {
        setAiConfig(response.result);
        setAiNotice('');
        setAiError('');
      }
    } catch (error) {
      setAiError(errorMessage(error));
    }
  }

  async function saveAi(patch: AiConfigPatch): Promise<void> {
    setAiNotice('');
    setAiError('');
    const result = await callAi<AiConfig>('ai.setConfig', patch);
    if (result) {
      setAiConfig(result);
      setAiNotice('已保存');
    }
  }

  async function testAi(): Promise<void> {
    setAiNotice('测试中…');
    setAiError('');
    const result = await callAi<{
      ok: true;
      latencyMs: number;
      model: string;
    }>('ai.testConnection', {});
    if (result) {
      setAiNotice(`连接成功：${result.model}，${result.latencyMs}ms`);
    }
  }

  async function toggleBundle(id: string, enabled: boolean): Promise<void> {
    setBundles((current) =>
      current.map((bundle) =>
        bundle.id === id ? { ...bundle, enabled } : bundle,
      ),
    );

    const response = await invoke<{ restartRequired: boolean }>(
      'bundle.toggle',
      { id, enabled },
    );

    if (response) {
      setSettingsNotice('已保存，重启后生效');
    }
    await refreshSettings();
  }

  async function togglePlugin(id: string, enabled: boolean): Promise<void> {
    setPlugins((current) =>
      current.map((plugin) =>
        plugin.id === id ? { ...plugin, enabled } : plugin,
      ),
    );

    const response = await invoke<{ restartRequired: boolean }>(
      'plugin.toggle',
      { id, enabled },
    );

    if (response) {
      setSettingsNotice('已保存，重启后生效');
    }
    await refreshSettings();
  }

  async function runUpdate(
    action:
      | 'check'
      | 'download'
      | 'retry-download'
      | 'pause'
      | 'resume'
      | 'cancel-download'
      | 'install'
      | 'install-on-quit'
      | 'snooze'
      | 'skip'
      | 'unskip'
      | 'open-release'
      | 'open-current-release',
  ): Promise<void> {
    const api = window.workbench?.update;
    if (!api) return;

    setUpdateError('');
    try {
      if (action === 'check' || action === 'download' || action === 'install') {
        setUpdate(await api[action]());
      } else if (action === 'retry-download') {
        setUpdate(await api.retryDownload());
      } else if (action === 'pause') {
        setUpdate(await api.pause());
      } else if (action === 'resume') {
        setUpdate(await api.resume());
      } else if (action === 'cancel-download') {
        setUpdate(await api.cancelDownload());
      } else if (action === 'install-on-quit') {
        setUpdate(await api.installOnQuit());
      } else if (action === 'snooze') {
        setUpdate(await api.snooze());
      } else if (action === 'skip') {
        setUpdate(await api.skipVersion());
      } else if (action === 'unskip') {
        setUpdate(await api.unskip());
      } else if (action === 'open-current-release') {
        await api.openRelease({ current: true });
      } else {
        await api.openRelease();
      }
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : String(error));
    }
  }

  async function saveUpdatePreferences(
    patch: Partial<UpdatePreferences>,
  ): Promise<void> {
    const api = window.workbench?.update;
    if (!api) return;
    setUpdateError('');
    // 先本地生效，避免开关等待 IPC 往返时被受控输入弹回
    const previous = update;
    setUpdate((current) =>
      current
        ? {
            ...current,
            preferences: { ...current.preferences, ...patch },
          }
        : current,
    );
    try {
      setUpdate(await api.setPreferences(patch));
    } catch (error) {
      setUpdate(previous);
      setUpdateError(error instanceof Error ? error.message : String(error));
    }
  }

  useEffect(() => {
    if (window.workbench) {
      setHostStatus('preload 已连接');
      void refreshSettings();
    } else {
      setHostStatus('preload 未加载（可能不在 Electron 中运行）');
    }
  }, []);

  useEffect(() => {
    const host = window.workbench?.host;
    if (!host) return;
    return host.onFailed((message) => {
      setHostStatus(`宿主启动失败：${message}`);
      setSettingsError(`宿主启动失败：${message}`);
    });
  }, []);

  useEffect(() => {
    const api = window.workbench?.update;
    if (!api) return;

    let pushed = false;
    const unsubscribe = api.onState((state) => {
      pushed = true;
      setUpdateError('');
      setUpdate(state);
    });

    void api
      .getState()
      .then((state) => {
        if (!pushed) setUpdate(state);
      })
      .catch((error: unknown) => {
        setUpdateError(error instanceof Error ? error.message : String(error));
      });

    return unsubscribe;
  }, []);

  const uiPlugins = plugins.filter(
    (plugin) => plugin.enabled && Boolean(plugin.ui?.entry),
  );
  const activePlugin =
    uiPlugins.find((plugin) => plugin.id === activePluginId) ?? uiPlugins[0];

  useEffect(() => {
    if (
      activePluginId &&
      !uiPlugins.some((plugin) => plugin.id === activePluginId)
    ) {
      setActivePluginId(uiPlugins[0]?.id ?? null);
    }
  }, [plugins, activePluginId]);

  // 首次打开插件页后才常驻 iframe，避免启动时就加载插件界面
  useEffect(() => {
    if (tab === 'plugins') setPluginsVisited(true);
  }, [tab]);

  useEffect(() => {
    if (tab === 'ai') setAiVisited(true);
  }, [tab]);

  const showPlugins = pluginsVisited || tab === 'plugins';

  const openPlugin = (id: string): void => {
    setActivePluginId(id);
    setTab('plugins');
  };

  const toggleSidebar = (): void => {
    setSidebarCollapsed((current) => {
      const next = !current;
      localStorage.setItem(
        'workbench.sidebar.collapsed',
        next ? '1' : '0',
      );
      return next;
    });
  };

  return (
    <div className="app-shell">
      <WindowControls />
      <div className="app-body">
        <Sidebar
          tab={tab}
          onTabChange={setTab}
          uiPlugins={uiPlugins}
          activePluginId={activePluginId}
          onSelectPlugin={openPlugin}
          collapsed={sidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          update={update}
          hostStatus={hostStatus}
          onOpenSettings={() => setTab('settings')}
        />

        <main className="app-main">
          <UpdateBanner
            update={update}
            showPrompt={tab !== 'settings'}
            onAction={(action) => void runUpdate(action)}
            onOpenSettings={() => setTab('settings')}
          />

          {tab === 'workbench' && (
            <WorkbenchPage
              bundles={bundles}
              plugins={plugins}
              hostStatus={hostStatus}
              update={update}
              onRefresh={() => void refreshSettings()}
              onOpenPlugin={openPlugin}
            />
          )}

          <div
            style={{ display: tab === 'plugins' ? 'contents' : 'none' }}
          >
            {showPlugins && (
              <PluginsPage
                uiPlugins={uiPlugins}
                activePlugin={activePlugin}
                onSelectPlugin={openPlugin}
                onOpenSettings={() => setTab('settings')}
              />
            )}
          </div>

          <div style={{ display: tab === 'ai' ? 'contents' : 'none' }}>
            {aiVisited && (
              <AiPage
                aiEnabled={bundles.some(
                  (bundle) => bundle.id === 'ai' && bundle.enabled,
                )}
                onOpenSettings={() => setTab('settings')}
              />
            )}
          </div>

          {tab === 'backup' && (
            <Suspense
              fallback={
                <div className="page">
                  <small className="muted">加载中…</small>
                </div>
              }
            >
              <BackupOverviewPage />
            </Suspense>
          )}

          {tab === 'settings' && (
            <SettingsPage
              bundles={bundles}
              plugins={plugins}
              update={update}
              updateError={updateError}
              settingsNotice={settingsNotice}
              settingsError={settingsError}
              aiError={aiError}
              hostStatus={hostStatus}
              onToggleBundle={(id, enabled) => void toggleBundle(id, enabled)}
              onTogglePlugin={(id, enabled) => void togglePlugin(id, enabled)}
              onUpdateAction={(action) => void runUpdate(action)}
              onUpdatePreferences={(patch) =>
                void saveUpdatePreferences(patch)
              }
              onRefresh={() => void refreshSettings()}
              aiConfig={aiConfig}
              aiNotice={aiNotice}
              aiEnabled={bundles.some(
                (bundle) => bundle.id === 'ai' && bundle.enabled,
              )}
              onSaveAi={(patch) => void saveAi(patch)}
              onTestAi={() => void testAi()}
            />
          )}
        </main>
      </div>
    </div>
  );
}
