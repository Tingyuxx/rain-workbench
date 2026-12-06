import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';

export function TitleBar({ title }: { title: string }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const api = window.workbench?.window;
    if (!api) return;

    void api.isMaximized().then(setMaximized).catch(() => {});
    return api.onMaximizedChange(setMaximized);
  }, []);

  const api = window.workbench?.window;

  return (
    <header className="titlebar" data-testid="app-titlebar">
      <span className="titlebar-icon">听</span>
      <span className="titlebar-title">{title}</span>

      <div className="window-controls" onDoubleClick={(event) => event.stopPropagation()}>
        <button
          className="window-control"
          aria-label="最小化"
          data-testid="window-minimize"
          onClick={() => api?.minimize()}
        >
          <Minus size={14} />
        </button>
        <button
          className="window-control"
          aria-label={maximized ? '还原' : '最大化'}
          data-testid="window-maximize"
          onClick={() => api?.toggleMaximize()}
        >
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          className="window-control close"
          aria-label="关闭"
          data-testid="window-close"
          onClick={() => api?.close()}
        >
          <X size={15} />
        </button>
      </div>
    </header>
  );
}
