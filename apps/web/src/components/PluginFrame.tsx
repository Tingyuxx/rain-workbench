import { useEffect, useRef } from 'react';
import type { PluginInfo } from '../types';

export function PluginFrame({ plugin }: { plugin: PluginInfo }) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const nonceRef = useRef<string | null>(null);
  if (!nonceRef.current) {
    nonceRef.current = crypto.randomUUID();
  }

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
      const response = allowed.includes(method)
        ? ((await window.workbench?.invoke(method, data.request?.params)) ?? {
            error: { code: -32603, message: 'workbench bridge unavailable' },
          })
        : { error: { code: -32601, message: 'method not allowed' } };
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

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [plugin.id, plugin.ui?.entry]);

  if (!plugin.ui) return null;

  return (
    <iframe
      ref={iframeRef}
      className="plugin-frame"
      title={plugin.ui.title ?? plugin.id}
      sandbox="allow-scripts allow-same-origin"
    />
  );
}
