import {
  useSyncExternalStore,
  type MutableRefObject,
} from 'react';
import type { NoteEditorHandle } from './NoteEditor';
import type { OutlineStore } from './outline-store';

interface OutlinePanelProps {
  store: OutlineStore;
  editorRef: MutableRefObject<NoteEditorHandle | null>;
}

export function OutlinePanel({ store, editorRef }: OutlinePanelProps) {
  const outline = useSyncExternalStore(store.subscribe, store.get);

  return (
    <aside className="notes-outline" data-testid="notes-outline">
      <h3>大纲</h3>
      {outline.length === 0 ? (
        <p className="notes-outline-empty">
          用标题（#）组织正文，这里会显示目录
        </p>
      ) : (
        <div className="notes-outline-list">
          {outline.map((item, index) => (
            <button
              key={`${index}-${item.level}-${item.text}`}
              className="notes-outline-item"
              data-testid={`notes-outline-item-${index}`}
              style={{
                paddingLeft: `${10 + (item.level - 1) * 10}px`,
              }}
              onClick={() => editorRef.current?.scrollToHeading(index)}
            >
              {item.text}
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
