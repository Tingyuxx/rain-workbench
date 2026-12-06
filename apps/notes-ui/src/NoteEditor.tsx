import { useEffect, useRef } from 'react';
import { Crepe, CrepeFeature } from '@milkdown/crepe';
import '@milkdown/crepe/theme/common/prosemirror.css';
import '@milkdown/crepe/theme/common/reset.css';
import '@milkdown/crepe/theme/common/block-edit.css';
import '@milkdown/crepe/theme/common/code-mirror.css';
import '@milkdown/crepe/theme/common/cursor.css';
import '@milkdown/crepe/theme/common/link-tooltip.css';
import '@milkdown/crepe/theme/common/list-item.css';
import '@milkdown/crepe/theme/common/placeholder.css';
import '@milkdown/crepe/theme/common/toolbar.css';
import '@milkdown/crepe/theme/common/table.css';
import '@milkdown/crepe/theme/frame.css';
import type { Note } from './types';

interface NoteEditorProps {
  note: Note;
  onChange: (markdown: string) => void;
  onError?: (message: string) => void;
}

export function NoteEditor({ note, onChange, onError }: NoteEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onErrorRef = useRef(onError);
  onChangeRef.current = onChange;
  onErrorRef.current = onError;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const crepe = new Crepe({
      root,
      defaultValue: note.body,
      features: {
        [CrepeFeature.ImageBlock]: false,
        [CrepeFeature.Latex]: false,
        [CrepeFeature.AI]: false,
        [CrepeFeature.TopBar]: false,
      },
    });

    let active = true;
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown) => {
        // 编辑器销毁后残留事件不应再写入当前草稿
        if (active) onChangeRef.current(markdown);
      });
    });

    void crepe.create().catch((error: unknown) => {
      onErrorRef.current?.(
        error instanceof Error ? error.message : String(error),
      );
    });

    return () => {
      active = false;
      void crepe.destroy();
    };
  }, [note.id]);

  return (
    <div
      className="note-editor"
      data-testid="notes-editor"
      ref={rootRef}
    />
  );
}
