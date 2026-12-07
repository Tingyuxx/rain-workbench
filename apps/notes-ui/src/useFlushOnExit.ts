import { useEffect, useRef } from 'react';

// 窗口关闭、失焦或页面隐藏时兜底保存
export function useFlushOnExit(flush: () => void): void {
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    const run = (): void => flushRef.current();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') run();
    };

    window.addEventListener('beforeunload', run);
    window.addEventListener('blur', run);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', run);
      window.removeEventListener('blur', run);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
}
