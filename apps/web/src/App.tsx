import { useEffect, useRef, useState } from 'react';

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
}

interface RpcResult<T> {
  result?: T;
  error?: { message?: string };
}

function stringify(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const nonceRef = useRef<string | null>(null);
  if (!nonceRef.current) {
    nonceRef.current = crypto.randomUUID();
  }
  const [result, setResult] = useState('尚未调用');
  const [hostStatus, setHostStatus] = useState('连接检查中');
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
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
    const iframe = iframeRef.current;
    if (!iframe) return;

    iframe.src = `workbench-plugin://demo/index.html?nonce=${nonceRef.current}`;

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== 'workbench-plugin://demo') return;

      const data = event.data as
        | {
            source?: string;
            nonce?: string;
            request?: { method?: string; params?: unknown };
          }
        | undefined;

      if (!data || data.source !== 'plugin' || data.nonce !== nonceRef.current) {
        return;
      }

      const method = data.request?.method;
      if (!method) return;

      const response = await window.workbench?.invoke(
        method,
        data.request?.params,
      );
      setResult(stringify(response));
      iframe.contentWindow?.postMessage(
        {
          source: 'host',
          nonce: nonceRef.current,
          response,
        },
        'workbench-plugin://demo',
      );
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (window.workbench) {
      setHostStatus('preload 已连接');
      void refreshSettings();
    } else {
      setHostStatus('preload 未加载（可能不在 Electron 中运行）');
    }
  }, []);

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

  return (
    <main className="app">
      <header className="header">
        <div>
          <h1>听雨工作台</h1>
          <p className="subtitle">M2 配置分层 · Electron + Cordis</p>
        </div>
        <span className="status">{hostStatus}</span>
      </header>

      <section className="panel">
        <h2>主进程 → 宿主 → 插件</h2>
        <div className="button-row">
          <button onClick={ping}>调用 app.ping</button>
          <button onClick={greet}>调用 app.greet</button>
        </div>
        <pre className="result">{result}</pre>
      </section>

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
            {plugins.length === 0 && <p className="hint">没有启用中的插件</p>}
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

      <section className="panel">
        <h2>插件 iframe（独立源）</h2>
        <p className="hint">
          下面页面通过 <code>workbench-plugin://demo/</code> 加载，使用 postMessage
          经宿主调用 <code>app.ping</code>。
        </p>
        <iframe
          ref={iframeRef}
          className="plugin-frame"
          title="示例插件"
          sandbox="allow-scripts allow-same-origin"
        />
      </section>
    </main>
  );
}
