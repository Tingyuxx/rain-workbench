import { useEffect } from 'react';
import { DatabaseView } from './DatabaseView';
import { HistoryModal } from './HistoryModal';
import { MediaPicker } from './MediaPicker';
import { TemplateManager } from './TemplateManager';
import { TemplatePicker } from './TemplatePicker';
import type { MediaAsset, NoteSummary, NoteTemplate } from './types';

interface NotesOverlaysProps {
  pickerOpen: boolean;
  onClosePicker: () => void;
  onInsertMedia: (asset: MediaAsset) => void;
  templatePickerOpen: boolean;
  templates: NoteTemplate[];
  onChooseTemplate: (template: NoteTemplate | null) => void;
  onCloseTemplatePicker: () => void;
  templateManagerOpen: boolean;
  templateError: string;
  onSaveTemplate: (input: {
    id?: string;
    name: string;
    body: string;
  }) => Promise<NoteTemplate | null>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onCloseTemplateManager: () => void;
  databaseOpen: boolean;
  notes: NoteSummary[];
  busyNoteId: string | null;
  onOpenNote: (id: string) => void;
  onEditProperty: (
    noteId: string,
    key: string,
    value: string,
  ) => Promise<string | null>;
  onRefreshList: () => void;
  onCloseDatabase: () => void;
  historyOpen: boolean;
  activeNoteId: string | null;
  onRestoreHistory: (snapshotId: string) => Promise<void>;
  onCloseHistory: () => void;
  mediaPreview: { url: string; title: string } | null;
  onCloseMediaPreview: () => void;
}

/** 笔记页的挂载型覆盖层：媒体选择、模板、数据库视图、历史、媒体预览。 */
export function NotesOverlays({
  pickerOpen,
  onClosePicker,
  onInsertMedia,
  templatePickerOpen,
  templates,
  onChooseTemplate,
  onCloseTemplatePicker,
  templateManagerOpen,
  templateError,
  onSaveTemplate,
  onDeleteTemplate,
  onCloseTemplateManager,
  databaseOpen,
  notes,
  busyNoteId,
  onOpenNote,
  onEditProperty,
  onRefreshList,
  onCloseDatabase,
  historyOpen,
  activeNoteId,
  onRestoreHistory,
  onCloseHistory,
  mediaPreview,
  onCloseMediaPreview,
}: NotesOverlaysProps) {
  useEffect(() => {
    if (!mediaPreview) return;
    function onKey(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onCloseMediaPreview();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mediaPreview, onCloseMediaPreview]);

  return (
    <>
      {pickerOpen && (
        <MediaPicker onClose={onClosePicker} onInsert={onInsertMedia} />
      )}

      {templatePickerOpen && (
        <TemplatePicker
          templates={templates}
          onChoose={onChooseTemplate}
          onClose={onCloseTemplatePicker}
        />
      )}

      {templateManagerOpen && (
        <TemplateManager
          templates={templates}
          error={templateError}
          onSave={onSaveTemplate}
          onDelete={onDeleteTemplate}
          onClose={onCloseTemplateManager}
        />
      )}

      {databaseOpen && (
        <DatabaseView
          notes={notes}
          busyNoteId={busyNoteId}
          onOpenNote={onOpenNote}
          onEditProperty={onEditProperty}
          onRefresh={onRefreshList}
          onClose={onCloseDatabase}
        />
      )}

      {historyOpen && activeNoteId && (
        <HistoryModal
          noteId={activeNoteId}
          onRestore={onRestoreHistory}
          onClose={onCloseHistory}
        />
      )}

      {mediaPreview && (
        <div
          className="notes-media-preview"
          data-testid="notes-media-preview"
          role="dialog"
          aria-modal="true"
          aria-label="媒体预览"
          tabIndex={-1}
          onClick={(event) => {
            if (event.target === event.currentTarget) onCloseMediaPreview();
          }}
        >
          <div className="notes-media-preview-box">
            <div className="notes-media-preview-head">
              <strong>{mediaPreview.title}</strong>
              <button
                data-testid="notes-media-preview-close"
                aria-label="关闭"
                onClick={onCloseMediaPreview}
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
    </>
  );
}
