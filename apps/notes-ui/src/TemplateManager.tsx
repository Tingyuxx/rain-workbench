import { useEffect, useState } from 'react';
import type { NoteTemplate } from './types';

interface TemplateManagerProps {
  templates: NoteTemplate[];
  error: string;
  onSave: (input: {
    id?: string;
    name: string;
    body: string;
  }) => Promise<NoteTemplate | null>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}

interface Draft {
  id?: string;
  name: string;
  body: string;
}

export function TemplateManager({
  templates,
  error,
  onSave,
  onDelete,
  onClose,
}: TemplateManagerProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmId) return;
    const timer = setTimeout(() => setConfirmId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmId]);

  async function save(): Promise<void> {
    if (!draft || !draft.name.trim()) return;
    setBusy(true);
    const saved = await onSave(draft);
    setBusy(false);
    // 保存失败时保留草稿，便于修改后重试
    if (saved) setDraft(null);
  }

  async function remove(template: NoteTemplate): Promise<void> {
    if (confirmId !== template.id) {
      setConfirmId(template.id);
      return;
    }
    setConfirmId(null);
    setBusy(true);
    await onDelete(template.id);
    setBusy(false);
    if (draft?.id === template.id) setDraft(null);
  }

  return (
    <div
      className="notes-modal"
      data-testid="notes-template-manager"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="notes-modal-box wide">
        <div className="notes-modal-head">
          <strong>模板管理</strong>
          <button
            data-testid="notes-template-manager-close"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {error && <p className="notes-error">{error}</p>}

        <div className="notes-template-layout">
          <div className="notes-template-list">
            <button
              className="notes-template-new"
              data-testid="notes-template-new"
              onClick={() => setDraft({ name: '', body: '' })}
            >
              + 新建模板
            </button>
            {templates.map((template) => (
              <div
                className={`notes-template-row${
                  draft?.id === template.id ? ' active' : ''
                }`}
                key={template.id}
              >
                <button
                  className="notes-template-name"
                  data-testid={`notes-template-edit-${template.id}`}
                  onClick={() =>
                    setDraft({
                      id: template.id,
                      name: template.name,
                      body: template.body,
                    })
                  }
                >
                  {template.name}
                </button>
                <button
                  className="notes-template-delete"
                  data-testid={`notes-template-delete-${template.id}`}
                  disabled={busy}
                  aria-label={
                    confirmId === template.id ? '确认删除模板' : '删除模板'
                  }
                  onClick={() => void remove(template)}
                >
                  {confirmId === template.id ? '确认删除' : '删除'}
                </button>
              </div>
            ))}
            {templates.length === 0 && (
              <p className="notes-template-empty">还没有模板</p>
            )}
          </div>

          {draft && (
            <div className="notes-template-editor">
              <input
                className="notes-template-name-input"
                data-testid="notes-template-name"
                placeholder="模板名称"
                maxLength={60}
                value={draft.name}
                onChange={(event) =>
                  setDraft({ ...draft, name: event.target.value })
                }
              />
              <textarea
                className="notes-template-body"
                data-testid="notes-template-body"
                placeholder="模板正文，可写 {{date}} {{time}} {{title}}"
                value={draft.body}
                onChange={(event) =>
                  setDraft({ ...draft, body: event.target.value })
                }
              />
              <div className="notes-template-actions">
                <button
                  data-testid="notes-template-save"
                  disabled={busy || !draft.name.trim()}
                  onClick={() => void save()}
                >
                  保存
                </button>
                <button onClick={() => setDraft(null)}>取消</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
