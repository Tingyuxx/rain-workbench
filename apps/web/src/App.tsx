import { useEffect, useRef, useState } from 'react';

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

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    iframe.src = `workbench-plugin://demo/index.html?nonce=${nonceRef.current}`;

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== 'workbench-plugin://demo') return;

      const data = event.data as
        | { source?: string; nonce?: string; request?: { method?: string; params?: unknown } }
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

  return (
    <main className="app">
      <header className="header">
        <div>
          <h1>听雨工作台</h1>
          <p className="subtitle">M0.5 垂直切片 · Electron + Cordis</p>
        </div>
        <span className="status">{hostStatus}</span>
      </header>

      <section className="panel">
        <h2>主进程 → 宿主 → 插件</h2>
        <button onClick={ping}>调用 app.ping</button>
        <pre className="result">{result}</pre>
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
