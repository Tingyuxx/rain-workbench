import { useCallback, useEffect, useRef, useState } from 'react';
import { MediaPicker } from './MediaPicker';
import { DatabaseView } from './DatabaseView';
import { HistoryModal } from './HistoryModal';
import { NoteEditor } from './NoteEditor';
import { NoteLinks } from './NoteLinks';
import { NotesSidebar } from './NotesSidebar';
import { NotesToolbar } from './NotesToolbar';
import { PropertiesPanel } from './PropertiesPanel';
import { TemplateManager } from './TemplateManager';
import { TemplatePicker } from './TemplatePicker';
import { invoke } from './rpc';
import { applyTemplate, errorMessage, todayTitle } from './notes-utils';
import { useNotesList } from './useNotesList';
import { useNotesSession } from './useNotesSession';
import { useTemplates } from './useTemplates';
import type { Note, NoteTask, NoteTemplate } from './types';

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

  const session = useNotesSession({
    refreshList: list.refreshList,
    onSaved: () => {
      void list.refreshList();
      void refreshTasks();
    },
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

  async function newBlankNote(): Promise<void> {
    await session.createNote('未命名笔记');
    await refreshTasks();
  }

  async function openToday(): Promise<void> {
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
  }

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

  async function toggleTask(task: NoteTask): Promise<void> {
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
  }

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
      const note = await invoke<Note>('notes.read', { id: noteId });
      const properties = { ...note.properties };
      const trimmed = value.trim();
      if (trimmed) properties[key] = trimmed;
      else delete properties[key];
      await invoke('notes.save', {
        id: noteId,
        title: note.title,
        tags: note.tags,
        body: note.body,
        properties,
      });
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
        onPropertyKey={(value) => {
          list.setPropertyKey(value);
          list.setPropertyValue('');
        }}
        propertyValue={list.propertyValue}
        onPropertyValue={list.setPropertyValue}
        activeId={session.activeId}
        onSelect={(id) => void session.selectNote(id)}
        onNew={() => void newBlankNote()}
        onNewFromTemplate={() => setTemplatePickerOpen(true)}
        onManageTemplates={() => setTemplateManagerOpen(true)}
        onOpenDatabase={() => setDatabaseOpen(true)}
        onToday={() => void openToday()}
        tasks={tasks}
        onToggleTask={(task) => void toggleTask(task)}
        onOpenTaskNote={(id) => void session.selectNote(id)}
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
                <NoteLinks
                  links={session.links}
                  onOpen={(id) => void session.selectNote(id)}
                  onCreate={(linkTitle) => void session.createNote(linkTitle)}
                />
              </div>

              {session.showOutline && (
                <aside className="notes-outline" data-testid="notes-outline">
                  <h3>大纲</h3>
                  {session.outline.length === 0 ? (
                    <p className="notes-outline-empty">
                      用标题（#）组织正文，这里会显示目录
                    </p>
                  ) : (
                    <div className="notes-outline-list">
                      {session.outline.map((item, index) => (
                        <button
                          key={`${index}-${item.level}-${item.text}`}
                          className="notes-outline-item"
                          data-testid={`notes-outline-item-${index}`}
                          style={{
                            paddingLeft: `${10 + (item.level - 1) * 10}px`,
                          }}
                          onClick={() =>
                            session.editorRef.current?.scrollToHeading(index)
                          }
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
