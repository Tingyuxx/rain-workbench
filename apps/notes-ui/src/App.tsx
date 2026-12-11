import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { MediaPicker } from './MediaPicker';
import { DatabaseView } from './DatabaseView';
import { HistoryModal } from './HistoryModal';

// 编辑器依赖较大，按需加载，避免笔记插件首屏解析整块编辑器代码
const NoteEditor = lazy(async () => {
  const module = await import('./NoteEditor');
  return { default: module.NoteEditor };
});
import { NoteLinks } from './NoteLinks';
import { NotesSidebar } from './NotesSidebar';
import { OutlinePanel } from './OutlinePanel';
import { NotesToolbar } from './NotesToolbar';
import { PropertiesPanel } from './PropertiesPanel';
import { TemplateManager } from './TemplateManager';
import { TemplatePicker } from './TemplatePicker';
import { invoke } from './rpc';
import { applyTemplate, errorMessage, todayTitle } from './notes-utils';
import { useNotesList } from './useNotesList';
import { useNotesSession } from './useNotesSession';
import { useTemplates } from './useTemplates';
import type { NoteTask, NoteTemplate } from './types';

export default function App() {
  const list = useNotesList();
  const templates = useTemplates();
  const [tasks, setTasks] = useState<NoteTask[]>([]);
  const [dataDir, setDataDir] = useState('');
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [templateManagerOpen, setTemplateManagerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [databaseOpen, setDatabaseOpen] = useState(false);
  const [viewBusyId, setViewBusyId] = useState<string | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    void invoke<{ dataDir: string }>('notes.info')
      .then((info) => setDataDir(info.dataDir))
      .catch(() => {});
  }, []);

  const refreshTasks = useCallback(async (): Promise<void> => {
    try {
      const result = await invoke<{ tasks: NoteTask[] }>('notes.tasks', {
        action: 'list',
      });
      setTasks(result?.tasks ?? []);
    } catch {
      // 待办加载失败不打断编辑
    }
  }, []);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleListRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void list.refreshList();
      void refreshTasks();
    }, 800);
  }, [list.refreshList, refreshTasks]);

  useEffect(
    () => () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    },
    [],
  );

  const session = useNotesSession({
    refreshList: list.refreshList,
    onSaved: scheduleListRefresh,
  });

  useEffect(() => {
    void refreshTasks();
  }, [refreshTasks]);

  useEffect(() => {
    if (list.loading || initializedRef.current) return;
    initializedRef.current = true;
    const first = list.notes[0];
    if (first) void session.selectNote(first.id);
  }, [list.loading, list.notes, session.selectNote]);

  const newBlankNote = useCallback(async (): Promise<void> => {
    await session.createNote('未命名笔记');
    await refreshTasks();
  }, [session.createNote, refreshTasks]);

  const openToday = useCallback(async (): Promise<void> => {
    const today = todayTitle();
    const existing = list.allNotes.find((note) => note.title === today);
    if (existing) {
      await session.selectNote(existing.id);
      return;
    }
    const daily = templates.templates.find((item) => item.name === '日记');
    await session.createNote(
      today,
      daily ? applyTemplate(daily.body, today) : '',
    );
    await refreshTasks();
  }, [
    list.allNotes,
    templates.templates,
    session.selectNote,
    session.createNote,
    refreshTasks,
  ]);

  async function createFromTemplate(
    template: NoteTemplate | null,
  ): Promise<void> {
    setTemplatePickerOpen(false);
    if (!template) {
      await newBlankNote();
      return;
    }
    const title =
      applyTemplate(template.name, template.name).trim() || '未命名笔记';
    await session.createNote(title, applyTemplate(template.body, title));
    await refreshTasks();
  }

  async function deleteActiveNote(): Promise<void> {
    await session.deleteNote();
    await refreshTasks();
  }

  const toggleTask = useCallback(async (task: NoteTask): Promise<void> => {
    try {
      const isActive = task.noteId === session.activeId;
      if (isActive && !(await session.flushSave())) return;
      await invoke('notes.tasks', {
        action: 'toggle',
        noteId: task.noteId,
        index: task.index,
        text: task.text,
      });
      if (isActive) await session.reloadActive();
      await Promise.all([refreshTasks(), list.refreshList()]);
    } catch (toggleError) {
      session.setError(errorMessage(toggleError));
    }
  }, [
    session.activeId,
    session.flushSave,
    session.reloadActive,
    session.setError,
    refreshTasks,
    list.refreshList,
  ]);

  async function restoreHistory(snapshotId: string): Promise<void> {
    const id = session.activeNote?.id;
    if (!id) return;
    // 先落盘当前编辑并清掉防抖计时器，恢复后才不会被旧稿覆盖
    if (!(await session.flushSave())) {
      throw new Error('当前笔记保存失败，未执行恢复');
    }
    await invoke('notes.history', {
      action: 'restore',
      id,
      snapshot: snapshotId,
    });
    await session.reloadActive();
    await Promise.all([list.refreshList(), refreshTasks()]);
  }

  async function updateNoteProperty(
    noteId: string,
    key: string,
    value: string,
  ): Promise<string | null> {
    if (viewBusyId) return '正在保存上一个修改，请稍候';
    setViewBusyId(noteId);
    try {
      if (noteId === session.activeId && !(await session.flushSave())) {
        return '当前笔记保存失败，属性未写入';
      }
      await invoke('notes.setProperty', { id: noteId, key, value });
      await list.refreshList();
      if (noteId === session.activeId) await session.reloadActive();
      return null;
    } catch (updateError) {
      return errorMessage(updateError);
    } finally {
      setViewBusyId(null);
    }
  }

  const error = session.error || list.error;

  // 稳定侧边栏回调，让 NotesSidebar 的 memo 在保存状态变化时跳过重渲
  const selectNote = useCallback(
    (id: string) => void session.selectNote(id),
    [session.selectNote],
  );
  const startBlankNote = useCallback(
    () => void newBlankNote(),
    [newBlankNote],
  );
  const openTemplatePicker = useCallback(
    () => setTemplatePickerOpen(true),
    [],
  );
  const openTemplateManager = useCallback(
    () => setTemplateManagerOpen(true),
    [],
  );
  const openDatabase = useCallback(() => setDatabaseOpen(true), []);
  const openTodayNote = useCallback(
    () => void openToday(),
    [openToday],
  );
  const toggleTaskAndRefresh = useCallback(
    (task: NoteTask) => void toggleTask(task),
    [toggleTask],
  );
  const changePropertyKey = useCallback(
    (value: string) => {
      list.setPropertyKey(value);
      list.setPropertyValue('');
    },
    [list.setPropertyKey, list.setPropertyValue],
  );

  return (
    <div className="notes-app" data-testid="notes-app">
      <NotesSidebar
        notes={list.notes}
        allTags={list.allTags}
        propertyKeys={list.propertyKeys}
        dataDir={dataDir}
        loading={list.loading}
        query={list.query}
        onQueryChange={list.setQuery}
        tagFilter={list.tagFilter}
        onTagFilter={list.setTagFilter}
        propertyKey={list.propertyKey}
        onPropertyKey={changePropertyKey}
        propertyValue={list.propertyValue}
        onPropertyValue={list.setPropertyValue}
        activeId={session.activeId}
        onSelect={selectNote}
        onNew={startBlankNote}
        onNewFromTemplate={openTemplatePicker}
        onManageTemplates={openTemplateManager}
        onOpenDatabase={openDatabase}
        onToday={openTodayNote}
        tasks={tasks}
        onToggleTask={toggleTaskAndRefresh}
        onOpenTaskNote={selectNote}
      />

      <section className="notes-main">
        {error && <p className="notes-error">{error}</p>}

        {list.loading ? (
          <div className="notes-loading">正在加载…</div>
        ) : session.activeNote ? (
          <>
            <NotesToolbar
              title={session.title}
              onTitle={session.changeTitle}
              tags={session.tags}
              onRemoveTag={session.removeTag}
              tagInput={session.tagInput}
              onTagInput={session.setTagInput}
              onAddTag={session.addTag}
              onInsertMedia={() => session.setPickerOpen(true)}
              onOpenHistory={() => setHistoryOpen(true)}
              showOutline={session.showOutline}
              onToggleOutline={session.toggleOutline}
              status={session.status}
              onRetry={session.retrySave}
              confirmDelete={session.confirmDelete}
              onConfirmDelete={() => void deleteActiveNote()}
              onCancelDelete={() => session.setConfirmDelete(false)}
              onDelete={() => session.setConfirmDelete(true)}
            />

            <PropertiesPanel
              properties={session.properties}
              onChange={session.changeProperties}
            />

            <div className="notes-body">
              <div className="notes-editor-wrap">
                <Suspense
                  fallback={
                    <div className="notes-editor-loading">
                      正在加载编辑器…
                    </div>
                  }
                >
                  <NoteEditor
                    key={`${session.activeNote.id}-${session.editorEpoch}`}
                    note={session.activeNote}
                    onChange={session.changeBody}
                    onError={session.setError}
                    onOpenWikiLink={(linkTitle) =>
                      void session.openWikiLink(linkTitle)
                    }
                    onOpenMedia={(url, mediaTitle) =>
                      session.setMediaPreview({ url, title: mediaTitle })
                    }
                    editorRef={session.editorRef}
                  />
                </Suspense>
                <NoteLinks
                  links={session.links}
                  onOpen={(id) => void session.selectNote(id)}
                  onCreate={(linkTitle) => void session.createNote(linkTitle)}
                />
              </div>

              {session.showOutline && (
                <OutlinePanel
                  store={session.outlineStore}
                  editorRef={session.editorRef}
                />
              )}
            </div>
          </>
        ) : (
          <div className="notes-empty-main">
            <p>还没有笔记</p>
            <button
              data-testid="notes-create-empty"
              onClick={() => void newBlankNote()}
            >
              新建第一篇笔记
            </button>
          </div>
        )}
      </section>

      {session.pickerOpen && (
        <MediaPicker
          onClose={() => session.setPickerOpen(false)}
          onInsert={session.insertMedia}
        />
      )}

      {templatePickerOpen && (
        <TemplatePicker
          templates={templates.templates}
          onChoose={(template) => void createFromTemplate(template)}
          onClose={() => setTemplatePickerOpen(false)}
        />
      )}

      {templateManagerOpen && (
        <TemplateManager
          templates={templates.templates}
          error={templates.error}
          onSave={templates.save}
          onDelete={templates.remove}
          onClose={() => setTemplateManagerOpen(false)}
        />
      )}

      {databaseOpen && (
        <DatabaseView
          notes={list.allNotes}
          busyNoteId={viewBusyId}
          onOpenNote={(id) => {
            setDatabaseOpen(false);
            void session.selectNote(id);
          }}
          onEditProperty={(noteId, key, value) =>
            updateNoteProperty(noteId, key, value)
          }
          onRefresh={() => void list.refreshList()}
          onClose={() => setDatabaseOpen(false)}
        />
      )}

      {historyOpen && session.activeNote && (
        <HistoryModal
          noteId={session.activeNote.id}
          onRestore={restoreHistory}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {session.mediaPreview && (
        <div
          className="notes-media-preview"
          data-testid="notes-media-preview"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              session.setMediaPreview(null);
            }
          }}
        >
          <div className="notes-media-preview-box">
            <div className="notes-media-preview-head">
              <strong>{session.mediaPreview.title}</strong>
              <button
                data-testid="notes-media-preview-close"
                onClick={() => session.setMediaPreview(null)}
              >
                ×
              </button>
            </div>
            <video
              data-testid="notes-media-preview-video"
              src={session.mediaPreview.url}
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
