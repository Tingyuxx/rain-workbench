import { useEffect, useRef, type MouseEvent, type RefObject } from 'react';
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
import {
  configureWikiLinkSerialization,
  wikiLinkPlugins,
} from './wiki-link';

export interface NoteEditorHandle {
  flush: () => void;
  scrollToHeading: (index: number) => void;
}

interface NoteEditorProps {
  note: Note;
  onChange: (markdown: string) => void;
  onError?: (message: string) => void;
  onOpenWikiLink: (title: string) => void;
  editorRef: RefObject<NoteEditorHandle | null>;
}

export function NoteEditor({
  note,
  onChange,
  onError,
  onOpenWikiLink,
  editorRef,
}: NoteEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onErrorRef = useRef(onError);
  const onOpenWikiLinkRef = useRef(onOpenWikiLink);
  onChangeRef.current = onChange;
  onErrorRef.current = onError;
  onOpenWikiLinkRef.current = onOpenWikiLink;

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

    crepe.editor.use(wikiLinkPlugins);
    crepe.editor.config(configureWikiLinkSerialization);
    let active = true;
    editorRef.current = {
      flush: () => {
        // 监听器有 200ms 防抖，切换/保存前主动取一次最新 Markdown
        if (active) onChangeRef.current(crepe.getMarkdown());
      },
      scrollToHeading: (index: number) => {
        if (!active) return;
        const headings = root.querySelectorAll(
          '.ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6',
        );
        headings[index]?.scrollIntoView({
          block: 'center',
          behavior: 'smooth',
        });
      },
    };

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
      editorRef.current = null;
      void crepe.destroy();
    };
  }, [note.id]);

  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = (event.target as HTMLElement | null)?.closest(
      '[data-wiki-link]',
    );
    if (!target) return;
    event.preventDefault();
    const title = target.getAttribute('data-wiki-title')?.trim();
    if (title) onOpenWikiLinkRef.current(title);
  };

  return (
    <div
      className="note-editor"
      data-testid="notes-editor"
      ref={rootRef}
      onClick={handleClick}
    />
  );
}
