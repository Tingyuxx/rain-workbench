import { useEffect, useRef, type MouseEvent } from 'react';

function focusableIn(node: HTMLElement | null): HTMLElement[] {
  if (!node) return [];
  return Array.from(
    node.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.getClientRects().length > 0);
}

/**
 * 弹窗遮罩的通用行为：点击遮罩关闭、Esc 关闭、焦点进入弹窗并在关闭后归还。
 * 样式类名由调用方保留，只复用行为与无障碍属性。
 */
export function useModalProps(
  onClose: () => void,
  escEnabled = true,
) {
  const ref = useRef<HTMLDivElement>(null);
  // 弹窗回调通常是父组件内联函数，放进 ref 避免每次重渲染都重新抢焦点
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const escRef = useRef(escEnabled);
  escRef.current = escEnabled;

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const node = ref.current;
    const initial = focusableIn(node)[0];
    (initial ?? node)?.focus();

    function onKey(event: globalThis.KeyboardEvent): void {
      // 内层编辑（表格/看板单元格）已用 Esc 取消编辑并 preventDefault，不再关闭弹层
      if (event.key === 'Escape') {
        if (escRef.current && !event.defaultPrevented) closeRef.current();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = focusableIn(node);
      if (items.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (!node.contains(document.activeElement)) {
        // 焦点在弹窗外（例如首个元素被禁用）时拉回弹窗
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, []);

  return {
    ref,
    role: 'dialog' as const,
    'aria-modal': true as const,
    tabIndex: -1,
    onClick: (event: MouseEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) onClose();
    },
  };
}
