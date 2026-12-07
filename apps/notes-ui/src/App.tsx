import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, ListTree } from 'lucide-react';
import { MediaPicker } from './MediaPicker';
import { NoteEditor, type NoteEditorHandle } from './NoteEditor';
import { NoteLinks } from './NoteLinks';
import { parseOutline, type OutlineItem } from './outline';
import { invoke } from './rpc';
import type {
  MediaAsset,
  Note,
  NoteLinks as NoteLinksData,
  NoteSummary,
} from './types';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function App() {
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [query, setQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dataDir, setDataDir] = useState('');
  const [links, setLinks] = useState<NoteLinksData | null>(null);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [showOutline, setShowOutline] = useState(
    () => localStorage.getItem('notes.outline') === '1',
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const filtersRef = useRef({ query: '', tag: '' });
  const draftRef = useRef({
    id: null as string | null,
    title: '',
    tags: [] as string[],
    body: '',
  });
  const editorRef = useRef<NoteEditorHandle | null>(null);
  const linksTokenRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef(false);
  const savingRef = useRef(false);
  const saveTaskRef = useRef<Promise<boolean> | null>(null);

  async function refreshList(): Promise<NoteSummary[]> {
    const { query: currentQuery, tag } = filtersRef.current;
    const hasFilter = Boolean(currentQuery.trim() || tag.trim());

    let all: NoteSummary[];
    let filtered: NoteSummary[];
    if (hasFilter) {
      const [searchResult, listResult] = await Promise.all([
        invoke<{ notes: NoteSummary[] }>('notes.search', {
          query: currentQuery,
          tag,
        }),
        invoke<{ notes: NoteSummary[] }>('notes.list'),
      ]);
      filtered = searchResult.notes;
      all = listResult.notes;
    } else {
      // 无过滤条件时，搜索结果与列表一致，只需一次全量查询
      all = (await invoke<{ notes: NoteSummary[] }>('notes.list')).notes;
      filtered = all;
    }

    setNotes(filtered);
    setAllTags(
      [...new Set(all.flatMap((note) => note.tags))].sort((a, b) =>
        a.localeCompare(b),
      ),
    );
    return filtered;
  }

  async function refreshLinks(id: string): Promise<void> {
    const token = ++linksTokenRef.current;
    try {
      const next = await invoke<NoteLinksData>('notes.links', { id });
      // 只接受当前笔记的最新一次结果，避免快速切换时旧响应覆盖
      if (token !== linksTokenRef.current || draftRef.current.id !== id) return;
      setLinks(next);
    } catch {
      if (token === linksTokenRef.current) setLinks(null);
    }
  }

  function scheduleSave(delay = 400): void {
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

  async function flushSave(): Promise<boolean> {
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
      };

      setStatus('saving');
      setError('');
      savingRef.current = true;

      const task = (async (): Promise<boolean> => {
        try {
          const saved = await invoke<Note>('notes.save', snapshot);
          setActiveNote((current) =>
            current && current.id === saved.id
              ? {
                  ...current,
                  title: saved.title,
                  tags: saved.tags,
                  updated: saved.updated,
                  excerpt: saved.excerpt,
                }
              : current,
          );
          setStatus('saved');
          void refreshList().catch(() => {});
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
  }

  const selectNote = useCallback(async (id: string) => {
    const ok = await flushSave();
    if (!ok) {
      setError('当前笔记保存失败，已停留在原笔记');
      return;
    }

    linksTokenRef.current += 1;
    setLinks(null);

    try {
      const note = await invoke<Note>('notes.read', { id });
      setActiveId(id);
      setActiveNote(note);
      setTitle(note.title);
      setTags(note.tags);
      setTagInput('');
      setStatus('idle');
      setConfirmDelete(false);
      setError('');
      draftRef.current = {
        id,
        title: note.title,
        tags: note.tags,
        body: note.body,
      };
      setOutline(parseOutline(note.body));
      void refreshLinks(id);
    } catch (readError) {
      setError(errorMessage(readError));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const all = await invoke<{ notes: NoteSummary[] }>('notes.list');
        if (cancelled) return;
        void invoke<{ dataDir: string }>('notes.info')
          .then((info) => {
            if (!cancelled) setDataDir(info.dataDir);
          })
          .catch(() => {});
        setNotes(all.notes);
        setAllTags(
          [...new Set(all.notes.flatMap((note) => note.tags))].sort((a, b) =>
            a.localeCompare(b),
          ),
        );
        if (all.notes[0]) await selectNote(all.notes[0].id);
      } catch (loadError) {
        if (!cancelled) setError(errorMessage(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    filtersRef.current = { query, tag: tagFilter };
    if (loading) return;

    const timer = setTimeout(() => {
      void refreshList().catch((searchError) =>
        setError(errorMessage(searchError)),
      );
    }, 250);

    return () => clearTimeout(timer);
  }, [query, tagFilter, loading]);

  useEffect(() => {
    const flush = () => {
      void flushSave();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };

    window.addEventListener('beforeunload', flush);
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('beforeunload', flush);
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  async function createNoteWithTitle(noteTitle: string): Promise<void> {
    try {
      if (!(await flushSave())) return;
      const note = await invoke<Note>('notes.create', { title: noteTitle });
      await refreshList();
      await selectNote(note.id);
    } catch (createError) {
      setError(errorMessage(createError));
    }
  }

  async function createNote(): Promise<void> {
    await createNoteWithTitle('未命名笔记');
  }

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
      await createNoteWithTitle(linkTitle);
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
      setTagInput('');
      setConfirmDelete(false);
      linksTokenRef.current += 1;
      setLinks(null);
      setOutline([]);
      draftRef.current = { id: null, title: '', tags: [], body: '' };
      const list = await refreshList();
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

  const changeBody = useCallback((markdown: string) => {
    if (draftRef.current.body === markdown) return;
    draftRef.current.body = markdown;
    setOutline(parseOutline(markdown));
    markDirty();
  }, []);

  function toggleOutline(): void {
    setShowOutline((current) => {
      const next = !current;
      localStorage.setItem('notes.outline', next ? '1' : '0');
      return next;
    });
  }

  function insertMedia(asset: MediaAsset): void {
    if (asset.kind === 'image') {
      editorRef.current?.insertImage(asset.url, asset.title);
    } else {
      editorRef.current?.insertVideo(asset.url, asset.title);
    }
    setPickerOpen(false);
  }

  const statusText =
    status === 'saving'
      ? '保存中…'
      : status === 'error'
        ? '保存失败'
        : status === 'saved'
          ? '已保存'
          : activeNote
            ? '已保存'
            : '';

  return (
    <div className="notes-app" data-testid="notes-app">
      <aside className="notes-sidebar">
        <div className="notes-sidebar-head">
          <button
            className="notes-new"
            data-testid="notes-new"
            onClick={() => void createNote()}
          >
            + 新建笔记
          </button>
          <input
            className="notes-search"
            data-testid="notes-search"
            placeholder="搜索笔记…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            className="notes-tag-filter"
            data-testid="notes-tag-filter"
            value={tagFilter}
            onChange={(event) => setTagFilter(event.target.value)}
          >
            <option value="">全部标签</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                {tag}
              </option>
            ))}
          </select>
        </div>

        <div className="notes-list">
          {notes.length === 0 ? (
            <p className="notes-empty">没有找到笔记</p>
          ) : (
            notes.map((note) => (
              <button
                key={note.id}
                className={`note-item${note.id === activeId ? ' active' : ''}`}
                data-testid={`note-item-${note.id}`}
                onClick={() => void selectNote(note.id)}
              >
                <span className="note-item-title">{note.title}</span>
                {note.tags.length > 0 && (
                  <span className="note-item-tags">
                    {note.tags.join(' · ')}
                  </span>
                )}
                <span className="note-item-meta">
                  {formatTime(note.updated)}
                  {note.excerpt ? ` · ${note.excerpt}` : ''}
                </span>
              </button>
            ))
          )}
        </div>

        {dataDir && (
          <p className="notes-data-dir" title={dataDir}>
            数据目录：{dataDir}
          </p>
        )}
      </aside>

      <section className="notes-main">
        {error && <p className="notes-error">{error}</p>}

        {loading ? (
          <div className="notes-loading">正在加载…</div>
        ) : activeNote ? (
          <>
            <div className="notes-toolbar">
              <input
                className="notes-title"
                data-testid="notes-title"
                value={title}
                placeholder="笔记标题"
                maxLength={200}
                onChange={(event) => changeTitle(event.target.value)}
              />

              <div className="notes-tags">
                {tags.map((tag) => (
                  <span key={tag} className="notes-tag">
                    {tag}
                    <button
                      type="button"
                      aria-label={`移除标签 ${tag}`}
                      onClick={() => removeTag(tag)}
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  className="notes-tag-input"
                  data-testid="notes-tag-input"
                  value={tagInput}
                  placeholder="+ 标签"
                  maxLength={40}
                  onChange={(event) => setTagInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',') {
                      event.preventDefault();
                      addTag();
                    }
                  }}
                />
              </div>

              <button
                className="notes-outline-toggle"
                data-testid="notes-insert-media"
                title="从媒体库插入图片或视频"
                onClick={() => setPickerOpen(true)}
              >
                <ImagePlus size={14} />
                插入媒体
              </button>

              <button
                className={`notes-outline-toggle${showOutline ? ' active' : ''}`}
                data-testid="notes-outline-toggle"
                title={showOutline ? '隐藏大纲' : '显示大纲'}
                onClick={toggleOutline}
              >
                <ListTree size={14} />
                大纲
              </button>

              <span className="notes-save" data-testid="notes-save-status">
                {statusText}
              </span>
              {status === 'error' && (
                <button
                  className="notes-retry"
                  data-testid="notes-retry"
                  onClick={() => {
                    pendingSaveRef.current = true;
                    void flushSave();
                  }}
                >
                  重试保存
                </button>
              )}

              {confirmDelete ? (
                <span className="notes-confirm">
                  确定删除？
                  <button
                    data-testid="notes-delete-confirm"
                    onClick={() => void deleteNote()}
                  >
                    删除
                  </button>
                  <button onClick={() => setConfirmDelete(false)}>取消</button>
                </span>
              ) : (
                <button
                  className="notes-delete"
                  data-testid="notes-delete"
                  onClick={() => setConfirmDelete(true)}
                >
                  删除
                </button>
              )}
            </div>

            <div className="notes-body">
              <div className="notes-editor-wrap">
                <NoteEditor
                  key={activeNote.id}
                  note={activeNote}
                  onChange={changeBody}
                  onError={setError}
                  onOpenWikiLink={(linkTitle) => void openWikiLink(linkTitle)}
                  onOpenMedia={(url, mediaTitle) =>
                    setMediaPreview({ url, title: mediaTitle })
                  }
                  editorRef={editorRef}
                />
                <NoteLinks
                  links={links}
                  onOpen={(id) => void selectNote(id)}
                  onCreate={(linkTitle) => void createNoteWithTitle(linkTitle)}
                />
              </div>

              {showOutline && (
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
              )}
            </div>
          </>
        ) : (
          <div className="notes-empty-main">
            <p>还没有笔记</p>
            <button
              data-testid="notes-create-empty"
              onClick={() => void createNote()}
            >
              新建第一篇笔记
            </button>
          </div>
        )}
      </section>

      {pickerOpen && (
        <MediaPicker
          onClose={() => setPickerOpen(false)}
          onInsert={insertMedia}
        />
      )}

      {mediaPreview && (
        <div
          className="notes-media-preview"
          data-testid="notes-media-preview"
          onClick={(event) => {
            if (event.target === event.currentTarget) setMediaPreview(null);
          }}
        >
          <div className="notes-media-preview-box">
            <div className="notes-media-preview-head">
              <strong>{mediaPreview.title}</strong>
              <button
                data-testid="notes-media-preview-close"
                onClick={() => setMediaPreview(null)}
              >
                ×
              </button>
            </div>
            <video
              data-testid="notes-media-preview-video"
              src={mediaPreview.url}
              controls
              autoPlay
              preload="metadata"
            />
          </div>
        </div>
      )}
    </div>
  );
}
