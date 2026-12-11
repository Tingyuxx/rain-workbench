import { useEffect, useRef, useState } from 'react';
import type { PluginInfo } from '../types';

export function PluginFrame({ plugin }: { plugin: PluginInfo }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const nonceRef = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  if (!nonceRef.current) {
    nonceRef.current = crypto.randomUUID();
  }

  useEffect(() => {
    const iframe = iframeRef.current;
    const ui = plugin.ui;
    const nonce = nonceRef.current;
    if (!iframe || !ui || !nonce) return;

    const origin = `workbench-plugin://${plugin.id}`;

    const onMessage = async (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.origin !== origin) return;

      const data = event.data as
        | {
            source?: string;
            nonce?: string;
            request?: {
              id?: string;
              method?: string;
              params?: unknown;
            };
          }
        | undefined;

      if (!data || data.source !== 'plugin' || data.nonce !== nonce) {
        return;
      }

      const method = data.request?.method;
      if (!method) return;

      const allowed = ui.methods ?? [];
      let response: unknown;
      try {
        response = allowed.includes(method)
          ? ((await window.workbench?.invoke(method, data.request?.params)) ?? {
              error: { code: -32603, message: 'workbench bridge unavailable' },
            })
          : { error: { code: -32601, message: 'method not allowed' } };
      } catch (bridgeError) {
        response = {
          error: {
            code: -32603,
            message:
              bridgeError instanceof Error
                ? bridgeError.message
                : String(bridgeError),
          },
        };
      }
      iframe.contentWindow?.postMessage(
        {
          source: 'host',
          nonce,
          requestId: data.request?.id,
          response,
        },
        origin,
      );
    };

    // 先挂上消息监听再让 iframe 开始加载，避免插件启动即发的请求被漏收
    window.addEventListener('message', onMessage);
    setLoaded(false);
    setFrameSrc(`${origin}/${ui.entry}?nonce=${nonce}`);
    return () => window.removeEventListener('message', onMessage);
  }, [plugin.id, plugin.ui?.entry]);

  if (!plugin.ui) return null;

  return (
    <div className="plugin-frame-wrap">
      {!loaded && (
        <div className="plugin-frame-loading" data-testid="plugin-frame-loading">
          正在加载 {plugin.ui.title ?? plugin.id}…
        </div>
      )}
      <iframe
        ref={iframeRef}
        className="plugin-frame"
        src={frameSrc ?? undefined}
        title={plugin.ui.title ?? plugin.id}
        sandbox="allow-scripts allow-same-origin"
        onLoad={() => {
          // 忽略初始 about:blank 的 load 事件
          if (frameSrc) setLoaded(true);
        }}
      />
    </div>
  );
}
