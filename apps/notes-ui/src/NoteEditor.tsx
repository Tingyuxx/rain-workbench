import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type MouseEvent,
  type RefObject,
} from 'react';
import { Crepe, CrepeFeature } from '@milkdown/crepe';
import { editorViewCtx, parserCtx } from '@milkdown/kit/core';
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
import { invoke } from './rpc';
import type { Note } from './types';
import { mediaEmbed, mediaEmbedPlugins } from './media-embed';
import {
  configureWikiLinkSerialization,
  wikiLinkPlugins,
} from './wiki-link';

export interface NoteEditorHandle {
  flush: () => void;
  scrollToHeading: (index: number) => void;
  insertImage: (
    url: string,
    title: string,
    coords?: { left: number; top: number },
  ) => void;
  insertVideo: (url: string, title: string) => void;
  replaceMarkdown: (markdown: string) => void;
}

interface NoteEditorProps {
  note: Note;
  onChange: (markdown: string) => void;
  onError?: (message: string) => void;
  onOpenWikiLink: (title: string) => void;
  onOpenMedia: (url: string, title: string) => void;
  editorRef: RefObject<NoteEditorHandle | null>;
}

export function NoteEditor({
  note,
  onChange,
  onError,
  onOpenWikiLink,
  onOpenMedia,
  editorRef,
}: NoteEditorProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onErrorRef = useRef(onError);
  const onOpenWikiLinkRef = useRef(onOpenWikiLink);
  const onOpenMediaRef = useRef(onOpenMedia);
  onChangeRef.current = onChange;
  onErrorRef.current = onError;
  onOpenWikiLinkRef.current = onOpenWikiLink;
  onOpenMediaRef.current = onOpenMedia;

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
    crepe.editor.use(mediaEmbedPlugins);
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
      insertImage: (url, title, coords) => {
        if (!active) return;
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const imageType = view.state.schema.nodes.image;
          if (!imageType) return;
          const node = imageType.create({ src: url, alt: title, title });
          // 拖拽时优先插入到鼠标位置，找不到位置则放在当前光标处
          const at = coords ? view.posAtCoords(coords) : null;
          const tr = at
            ? view.state.tr.insert(at.pos, node)
            : view.state.tr.replaceSelectionWith(node);
          view.dispatch(tr.scrollIntoView());
          view.focus();
        });
      },
      insertVideo: (url: string, title: string) => {
        if (!active) return;
        crepe.editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const node = mediaEmbed.type(ctx).create({
            kind: 'video',
            url,
            title,
          });
          view.dispatch(
            view.state.tr.replaceSelectionWith(node).scrollIntoView(),
          );
          view.focus();
        });
      },
      replaceMarkdown: (markdown: string) => {
        if (!active) return;
        crepe.editor.action((ctx) => {
          try {
            const view = ctx.get(editorViewCtx);
            const parser = ctx.get(parserCtx);
            const doc = parser(markdown);
            if (!doc) return;
            const { state } = view;
            // 原位替换文档，避免整块编辑器重挂导致焦点丢失
            view.dispatch(
              state.tr
                .replaceWith(0, state.doc.content.size, doc.content)
                .scrollIntoView(),
            );
            view.focus();
          } catch {
            // 解析失败时保持原文档不动
          }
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
    const target = event.target as HTMLElement | null;
    const media = target?.closest('[data-media-embed]');
    if (media) {
      event.preventDefault();
      const url = media.getAttribute('data-media-url')?.trim();
      const title =
        media.getAttribute('data-media-title')?.trim() || '视频';
      if (url) onOpenMediaRef.current(url, title);
      return;
    }

    const wiki = target?.closest('[data-wiki-link]');
    if (!wiki) return;
    event.preventDefault();
    const title = wiki.getAttribute('data-wiki-title')?.trim();
    if (title) onOpenWikiLinkRef.current(title);
  };

  // 粘贴与拖拽共用：图片先入媒体库，再插入笔记
  const importImageFiles = (
    files: File[],
    coords?: { left: number; top: number },
  ): void => {
    void (async () => {
      try {
        for (const file of files) {
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () =>
              reject(reader.error ?? new Error('读取图片失败'));
            reader.readAsDataURL(file);
          });
          const asset = await invoke<{ url: string; title: string }>(
            'media.import',
            {
              kind: 'image',
              name: file.name || `image-${Date.now()}.png`,
              mime: file.type || 'image/png',
              data,
            },
          );
          if (asset) {
            editorRef.current?.insertImage(asset.url, asset.title, coords);
          }
        }
      } catch (importError) {
        onErrorRef.current?.(
          importError instanceof Error
            ? importError.message
            : String(importError),
        );
      }
    })();
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const files = [...(event.clipboardData?.files ?? [])].filter((file) =>
      file.type.startsWith('image/'),
    );
    if (files.length === 0) return;

    event.preventDefault();
    event.stopPropagation();
    importImageFiles(files);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    const files = [...event.dataTransfer.files].filter((file) =>
      file.type.startsWith('image/'),
    );
    if (files.length === 0) return;

    event.preventDefault();
    event.stopPropagation();
    importImageFiles(files, { left: event.clientX, top: event.clientY });
  };

  return (
    <div
      className="note-editor"
      data-testid="notes-editor"
      ref={rootRef}
      onClick={handleClick}
      onPasteCapture={handlePaste}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    />
  );
}
