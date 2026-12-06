import { useEffect, useRef, useState } from 'react';

interface UiContribution {
  entry: string;
  title?: string;
  slot?: string;
}

interface BundleInfo {
  id: string;
  name: string;
  enabled: boolean;
  pluginCount: number;
}

interface PluginInfo {
  id: string;
  name: string;
  enabled: boolean;
  ui?: UiContribution;
}

interface RpcResult<T> {
  result?: T;
  error?: { message?: string };
}

type Tab = 'workbench' | 'plugins' | 'settings';

function stringify(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function PluginFrame({ plugin }: { plugin: PluginInfo }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const nonceRef = useRef<string | null>(null);
  if (!nonceRef.current) {
    nonceRef.current = crypto.randomUUID();
  }
  const [lastResponse, setLastResponse] = useState('等待插件调用');

  useEffect(() => {
    const iframe = iframeRef.current;
    const ui = plugin.ui;
    const nonce = nonceRef.current;
    if (!iframe || !ui || !nonce) return;

    const origin = `workbench-plugin://${plugin.id}`;
    iframe.src = `${origin}/${ui.entry}?nonce=${nonce}`;

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== origin) return;

      const data = event.data as
        | {
            source?: string;
            nonce?: string;
            request?: { method?: string; params?: unknown };
          }
        | undefined;

      if (!data || data.source !== 'plugin' || data.nonce !== nonce) {
        return;
      }

      const method = data.request?.method;
      if (!method) return;

      const response = await window.workbench?.invoke(
        method,
        data.request?.params,
      );
      setLastResponse(stringify(response));
      iframe.contentWindow?.postMessage(
        { source: 'host', nonce, response },
        origin,
      );
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [plugin.id, plugin.ui?.entry]);

  if (!plugin.ui) return null;

  return (
    <>
      <p className="hint">
        通过 <code>workbench-plugin://{plugin.id}/{plugin.ui.entry}</code>{' '}
        加载，使用 postMessage 经宿主调用插件命令。
      </p>
      <iframe
        ref={iframeRef}
        className="plugin-frame"
        title={plugin.ui.title ?? plugin.id}
        sandbox="allow-scripts allow-same-origin"
      />
      <pre className="result">{lastResponse}</pre>
    </>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>('workbench');
  const [result, setResult] = useState('尚未调用');
  const [hostStatus, setHostStatus] = useState('连接检查中');
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [activePluginId, setActivePluginId] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState('');

  async function invoke<T>(
    method: string,
    params?: unknown,
  ): Promise<T | undefined> {
    if (!window.workbench) {
      setSettingsNotice('preload 未加载');
      return undefined;
    }

    const response = (await window.workbench.invoke(
      method,
      params,
    )) as RpcResult<T>;

    if (response.error) {
      setSettingsNotice(response.error.message ?? '调用失败');
      return undefined;
    }

    return response.result;
  }

  async function refreshSettings(): Promise<void> {
    const bundleResult = await invoke<{ bundles: BundleInfo[] }>('bundle.list');
    if (bundleResult) setBundles(bundleResult.bundles);

    const pluginResult = await invoke<{ plugins: PluginInfo[] }>('plugin.list');
    if (pluginResult) setPlugins(pluginResult.plugins);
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

  useEffect(() => {
    if (window.workbench) {
      setHostStatus('preload 已连接');
      void refreshSettings();
    } else {
      setHostStatus('preload 未加载（可能不在 Electron 中运行）');
    }
  }, []);

  const uiPlugins = plugins.filter(
    (plugin) => plugin.enabled && Boolean(plugin.ui?.entry),
  );
  const activePlugin =
    uiPlugins.find((plugin) => plugin.id === activePluginId) ?? uiPlugins[0];

  useEffect(() => {
    if (activePluginId && !uiPlugins.some((plugin) => plugin.id === activePluginId)) {
      setActivePluginId(uiPlugins[0]?.id ?? null);
    }
  }, [plugins, activePluginId]);

  const ping = async () => {
    if (!window.workbench) {
      setResult('preload 未加载');
      return;
    }
    const response = await window.workbench.invoke('app.ping', {
      from: 'host-ui',
    });
    setResult(stringify(response));
  };

  const greet = async () => {
    if (!window.workbench) {
      setResult('preload 未加载');
      return;
    }
    const response = await window.workbench.invoke('app.greet', {
      from: 'host-ui',
    });
    setResult(stringify(response));
  };

  const echo = async () => {
    if (!window.workbench) {
      setResult('preload 未加载');
      return;
    }
    const response = await window.workbench.invoke('worker.echo', {
      from: 'host-ui',
    });
    setResult(stringify(response));
  };

  const crash = async () => {
    if (!window.workbench) {
      setResult('preload 未加载');
      return;
    }
    const response = await window.workbench.invoke('worker.crash', {
      from: 'host-ui',
    });
    setResult(stringify(response));
  };

  return (
    <main className="app">
      <header className="header">
        <div>
          <h1>听雨工作台</h1>
          <p className="subtitle">M3 插件 UI · Electron + Cordis</p>
        </div>
        <span className="status">{hostStatus}</span>
      </header>

      <nav className="tabs">
        <button
          className={tab === 'workbench' ? 'tab active' : 'tab'}
          onClick={() => setTab('workbench')}
        >
          工作台
        </button>
        <button
          className={tab === 'plugins' ? 'tab active' : 'tab'}
          onClick={() => setTab('plugins')}
        >
          插件
        </button>
        <button
          className={tab === 'settings' ? 'tab active' : 'tab'}
          onClick={() => setTab('settings')}
        >
          设置
        </button>
      </nav>

      {tab === 'workbench' && (
        <section className="panel">
          <h2>主进程 → 宿主 → 插件</h2>
          <div className="button-row">
            <button onClick={ping}>调用 app.ping</button>
            <button onClick={greet}>调用 app.greet</button>
            <button onClick={echo}>调用 worker.echo</button>
            <button onClick={crash}>让 worker 崩溃</button>
          </div>
          <pre className="result">{result}</pre>
        </section>
      )}

      {tab === 'plugins' && (
        <section className="panel">
          <h2>插件页面</h2>
          {uiPlugins.length === 0 ? (
            <p className="hint">没有启用的插件界面。</p>
          ) : (
            <>
              <div className="plugin-toolbar">
                <label>
                  插件界面
                  <select
                    value={activePlugin?.id ?? ''}
                    onChange={(event) =>
                      setActivePluginId(event.target.value)
                    }
                  >
                    {uiPlugins.map((plugin) => (
                      <option key={plugin.id} value={plugin.id}>
                        {plugin.ui?.title ?? plugin.id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {activePlugin && (
                <PluginFrame key={activePlugin.id} plugin={activePlugin} />
              )}
            </>
          )}
        </section>
      )}

      {tab === 'settings' && (
        <section className="panel">
          <h2>功能包与插件</h2>
          <p className="hint">
            开关会写入 profile 与 user patch，重启应用后生效。
          </p>
          {settingsNotice && <p className="notice">{settingsNotice}</p>}

          <div className="settings-grid">
            <div>
              <h3>功能包</h3>
              {bundles.length === 0 && <p className="hint">未发现功能包</p>}
              {bundles.map((bundle) => (
                <label
                  key={bundle.id}
                  className="check-row"
                  data-testid={`bundle-${bundle.id}`}
                >
                  <input
                    type="checkbox"
                    checked={bundle.enabled}
                    onChange={(event) =>
                      void toggleBundle(bundle.id, event.target.checked)
                    }
                  />
                  <span>{bundle.name}</span>
                  <span className="muted">
                    {bundle.id} · {bundle.pluginCount} 个插件
                  </span>
                </label>
              ))}
            </div>

            <div>
              <h3>插件</h3>
              {plugins.length === 0 && (
                <p className="hint">没有启用中的插件</p>
              )}
              {plugins.map((plugin) => (
                <label
                  key={plugin.id}
                  className="check-row"
                  data-testid={`plugin-${plugin.id}`}
                >
                  <input
                    type="checkbox"
                    checked={plugin.enabled}
                    onChange={(event) =>
                      void togglePlugin(plugin.id, event.target.checked)
                    }
                  />
                  <span>{plugin.id}</span>
                  <span className="muted">{plugin.name}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
