import { useEffect, type MouseEvent } from 'react';

/**
 * 弹窗遮罩的通用行为：点击遮罩关闭、Esc 关闭，并声明对话框语义。
 * 样式类名由调用方保留，只复用行为与无障碍属性。
 */
export function useModalProps(
  onClose: () => void,
  escEnabled = true,
) {
  useEffect(() => {
    if (!escEnabled) return;
    function onKey(event: globalThis.KeyboardEvent): void {
      // 内层编辑（表格/看板单元格）已用 Esc 取消编辑并 preventDefault，不再关闭弹层
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, escEnabled]);

  return {
    role: 'dialog' as const,
    'aria-modal': true as const,
    tabIndex: -1,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) onClose();
    },
  };
}
