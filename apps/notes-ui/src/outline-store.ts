import type { OutlineItem } from './outline';

export interface OutlineStore {
  get: () => OutlineItem[];
  set: (items: OutlineItem[]) => void;
  subscribe: (listener: () => void) => () => void;
}

/**
 * 大纲的极简外部 store：让大纲面板单独订阅正文变化，
 * 避免每次输入都把整个笔记应用重渲一遍。
 */
export function createOutlineStore(): OutlineStore {
  let items: OutlineItem[] = [];
  const listeners = new Set<() => void>();

  return {
    get: () => items,
    set: (next) => {
      items = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
