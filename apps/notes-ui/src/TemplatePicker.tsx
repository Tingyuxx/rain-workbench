import { useModalProps } from '../../shared-ui/src/use-modal';
import type { NoteTemplate } from './types';

interface TemplatePickerProps {
  templates: NoteTemplate[];
  onChoose: (template: NoteTemplate | null) => void;
  onClose: () => void;
}

export function TemplatePicker({
  templates,
  onChoose,
  onClose,
}: TemplatePickerProps) {
  const modalProps = useModalProps(onClose);
  return (
    <div
      className="notes-modal"
      data-testid="notes-template-picker"
      {...modalProps}
    >
      <div className="notes-modal-box">
        <div className="notes-modal-head">
          <strong>新建笔记</strong>
          <button
            data-testid="notes-template-picker-close"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <button
          className="notes-template-choice"
          data-testid="notes-template-blank"
          onClick={() => onChoose(null)}
        >
          <strong>空白笔记</strong>
          <small>不使用模板</small>
        </button>

        {templates.map((template) => (
          <button
            key={template.id}
            className="notes-template-choice"
            data-testid={`notes-template-item-${template.id}`}
            onClick={() => onChoose(template)}
          >
            <strong>{template.name}</strong>
            <small>{template.body.slice(0, 80) || '空模板'}</small>
          </button>
        ))}

        {templates.length === 0 && (
          <p className="notes-template-empty">还没有模板，可在「模板管理」里创建。</p>
        )}
      </div>
    </div>
  );
}
