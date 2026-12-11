import {
  useCallback,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { invoke } from './rpc';
import { errorMessage } from './notes-utils';
import { parseOutline } from './outline';
import { createOutlineStore } from './outline-store';
import { useFlushOnExit } from './useFlushOnExit';
import type {
  MediaAsset,
  Note,
  NoteLinks as NoteLinksData,
  NoteSummary,
} from './types';
import type { NoteEditorHandle } from './NoteEditor';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface NotesSessionOptions {
  refreshList: () => Promise<NoteSummary[]>;
  onSaved?: () => void;
}

export function useNotesSession({
  refreshList,
  onSaved,
}: NotesSessionOptions) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [properties, setProperties] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [links, setLinks] = useState<NoteLinksData | null>(null);
  const [outlineStore] = useState(createOutlineStore);
  const [showOutline, setShowOutline] = useState(
    () => localStorage.getItem('notes.outline') === '1',
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);

  const optionsRef = useRef({ refreshList, onSaved });
  optionsRef.current = { refreshList, onSaved };

  const draftRef = useRef({
    id: null as string | null,
    title: '',
    tags: [] as string[],
    body: '',
    properties: {} as Record<string, string>,
    baselineProperties: {} as Record<string, string>,
  });
  const editorRef: MutableRefObject<NoteEditorHandle | null> = useRef(null);
  const linksTokenRef = useRef(0);
  const selectTokenRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef(false);
  const savingRef = useRef(false);
  const saveTaskRef = useRef<Promise<boolean> | null>(null);

  useFlushOnExit(() => void flushSave());

  const refreshLinks = useCallback(async (id: string): Promise<void> => {
    const token = ++linksTokenRef.current;
    try {
      const next = await invoke<NoteLinksData>('notes.links', { id });
      // 只接受当前笔记的最新一次结果，避免快速切换时旧响应覆盖
      if (token !== linksTokenRef.current || draftRef.current.id !== id) return;
      setLinks(next);
    } catch {
      if (token === linksTokenRef.current) setLinks(null);
    }
  }, []);

  function scheduleSave(delay = 600): void {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void flushSave();
    }, delay);
  }

  function markDirty(): void {
    pendingSaveRef.current = true;
    scheduleSave();
  }

  const flushSave = useCallback(async (): Promise<boolean> => {
    editorRef.current?.flush();
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (savingRef.current && saveTaskRef.current) {
      const ok = await saveTaskRef.current;
      if (!ok) return false;
    }

    while (pendingSaveRef.current && draftRef.current.id) {
      pendingSaveRef.current = false;
      const snapshot = {
        id: draftRef.current.id,
        title: draftRef.current.title,
        tags: [...draftRef.current.tags],
        body: draftRef.current.body,
        properties: { ...draftRef.current.properties },
        baselineProperties: { ...draftRef.current.baselineProperties },
      };

      setStatus('saving');
      setError('');
      savingRef.current = true;

      const task = (async (): Promise<boolean> => {
        try {
          const saved = await invoke<Note>('notes.save', snapshot);
          // 保存成功后以磁盘最新属性作为下一轮编辑的基线
          draftRef.current.baselineProperties = saved.properties ?? {};
          setActiveNote((current) =>
            current && current.id === saved.id
              ? {
                  ...current,
                  title: saved.title,
                  tags: saved.tags,
                  updated: saved.updated,
                  excerpt: saved.excerpt,
                  properties: saved.properties,
                }
              : current,
          );
          setStatus('saved');
          optionsRef.current.onSaved?.();
          void refreshLinks(saved.id);
          return true;
        } catch (saveError) {
          setStatus('error');
          setError(`保存失败：${errorMessage(saveError)}`);
          pendingSaveRef.current = true;
          return false;
        } finally {
          savingRef.current = false;
          saveTaskRef.current = null;
        }
      })();

      saveTaskRef.current = task;
      const ok = await task;
      if (!ok) return false;
    }

    return true;
  }, [refreshLinks]);

  const selectNote = useCallback(async (id: string) => {
    const token = ++selectTokenRef.current;
    const ok = await flushSave();
    if (!ok) {
      setError('当前笔记保存失败，已停留在原笔记');
      return;
    }

    linksTokenRef.current += 1;
    setLinks(null);

    try {
      const note = await invoke<Note>('notes.read', { id });
      // 快速连续切换时只接受最后一次请求
      if (token !== selectTokenRef.current) return;
      setActiveId(id);
      setActiveNote(note);
      setTitle(note.title);
      setTags(note.tags);
      setProperties(note.properties ?? {});
      setTagInput('');
      setStatus('idle');
      setConfirmDelete(false);
      setError('');
      draftRef.current = {
        id,
        title: note.title,
        tags: note.tags,
        body: note.body,
        properties: note.properties ?? {},
        baselineProperties: note.properties ?? {},
      };
      outlineStore.set(parseOutline(note.body));
      setEditorEpoch((current) => current + 1);
      void refreshLinks(id);
    } catch (readError) {
      setError(errorMessage(readError));
    }
  }, [flushSave, refreshLinks, outlineStore]);

  // 重新读取当前笔记正文（任务面板勾选后同步编辑器）
  const reloadActive = useCallback(async () => {
    // 有未保存/正在保存的编辑时不覆盖用户输入
    if (pendingSaveRef.current || savingRef.current) return;
    const id = draftRef.current.id;
    if (!id) return;
    try {
      const note = await invoke<Note>('notes.read', { id });
      setActiveNote(note);
      draftRef.current = {
        id,
        title: note.title,
        tags: note.tags,
        body: note.body,
        properties: note.properties ?? {},
        baselineProperties: note.properties ?? {},
      };
      setTitle(note.title);
      setTags(note.tags);
      setProperties(note.properties ?? {});
      outlineStore.set(parseOutline(note.body));
      if (editorRef.current) {
        editorRef.current.replaceMarkdown(note.body);
      } else {
        setEditorEpoch((current) => current + 1);
      }
      void refreshLinks(id);
    } catch (readError) {
      setError(errorMessage(readError));
    }
  }, [outlineStore, refreshLinks]);

  const createNote = useCallback(async (titleValue = '未命名笔记', body = ''): Promise<void> => {
    try {
      if (!(await flushSave())) return;
      const note = await invoke<Note>('notes.create', {
        title: titleValue,
        body,
      });
      await optionsRef.current.refreshList();
      await selectNote(note.id);
    } catch (createError) {
      setError(errorMessage(createError));
    }
  }, [flushSave, selectNote]);

  async function openWikiLink(linkTitle: string): Promise<void> {
    try {
      if (!(await flushSave())) return;
      const resolved = await invoke<{
        id: string | null;
        ambiguous: boolean;
      }>('notes.resolve', { title: linkTitle });
      if (resolved?.ambiguous) {
        setError(`有多篇同名笔记「${linkTitle}」，无法确定要打开哪一篇`);
        return;
      }
      if (resolved?.id) {
        await selectNote(resolved.id);
        return;
      }
      await createNote(linkTitle);
    } catch (resolveError) {
      setError(errorMessage(resolveError));
    }
  }

  async function deleteNote(): Promise<void> {
    const id = draftRef.current.id;
    if (!id) return;

    try {
      // 删除前放弃未落盘的改动，只等正在进行的保存结束
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = false;
      if (savingRef.current && saveTaskRef.current) {
        await saveTaskRef.current;
      }
      await invoke('notes.delete', { id });
      setActiveId(null);
      setActiveNote(null);
      setTitle('');
      setTags([]);
      setProperties({});
      setTagInput('');
      setConfirmDelete(false);
      linksTokenRef.current += 1;
      setLinks(null);
      outlineStore.set([]);
      draftRef.current = {
        id: null,
        title: '',
        tags: [],
        body: '',
        properties: {},
        baselineProperties: {},
      };
      const list = await optionsRef.current.refreshList();
      if (list[0]) await selectNote(list[0].id);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  function addTag(): void {
    const value = tagInput.trim().replace(/^#/, '').slice(0, 40);
    setTagInput('');
    if (!value || tags.includes(value)) return;
    const next = [...tags, value].slice(0, 50);
    setTags(next);
    draftRef.current.tags = next;
    markDirty();
  }

  function removeTag(tag: string): void {
    const next = tags.filter((item) => item !== tag);
    setTags(next);
    draftRef.current.tags = next;
    markDirty();
  }

  function changeTitle(value: string): void {
    setTitle(value);
    draftRef.current.title = value;
    markDirty();
  }

  // markDirty/scheduleSave 只读写 refs，捕获首帧引用是安全的
  const changeBody = useCallback((markdown: string) => {
    if (draftRef.current.body === markdown) return;
    draftRef.current.body = markdown;
    outlineStore.set(parseOutline(markdown));
    markDirty();
  }, []);

  function changeProperties(next: Record<string, string>): void {
    setProperties(next);
    draftRef.current.properties = next;
    markDirty();
  }

  function toggleOutline(): void {
    setShowOutline((current) => {
      const next = !current;
      localStorage.setItem('notes.outline', next ? '1' : '0');
      return next;
    });
  }

  function retrySave(): void {
    pendingSaveRef.current = true;
    void flushSave();
  }

  function insertMedia(asset: MediaAsset): void {
    if (asset.kind === 'image') {
      editorRef.current?.insertImage(asset.url, asset.title);
    } else {
      editorRef.current?.insertVideo(asset.url, asset.title);
    }
    setPickerOpen(false);
  }

  return {
    activeId,
    activeNote,
    title,
    tags,
    tagInput,
    setTagInput,
    properties,
    status,
    error,
    setError,
    confirmDelete,
    setConfirmDelete,
    links,
    outlineStore,
    showOutline,
    pickerOpen,
    setPickerOpen,
    mediaPreview,
    setMediaPreview,
    editorEpoch,
    editorRef,
    selectNote,
    reloadActive,
    createNote,
    openWikiLink,
    deleteNote,
    addTag,
    removeTag,
    changeTitle,
    changeBody,
    changeProperties,
    toggleOutline,
    insertMedia,
    flushSave,
    retrySave,
  };
}
