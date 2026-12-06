import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const api = window.workbench?.window;
    if (!api) return;

    void api.isMaximized().then(setMaximized).catch(() => {});
    return api.onMaximizedChange(setMaximized);
  }, []);

  const api = window.workbench?.window;

  return (
    <div className="window-controls" data-testid="window-controls">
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
  );
}
