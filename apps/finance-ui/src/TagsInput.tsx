import { useState } from 'react';

interface TagsInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  suggestions: string[];
}

/** 自由文本标签：回车添加、chip 可删除、最多 10 个。 */
export function TagsInput({ tags, onChange, suggestions }: TagsInputProps) {
  const [input, setInput] = useState('');

  function add(raw: string): void {
    const tag = raw.trim().slice(0, 20);
    setInput('');
    if (!tag || tags.includes(tag) || tags.length >= 10) return;
    onChange([...tags, tag]);
  }

  const available = suggestions.filter((tag) => !tags.includes(tag)).slice(0, 6);

  return (
    <div className="tags-input">
      <label className="fin-field">
        <span>标签</span>
        <input
          data-testid="finance-tx-tag-input"
          value={input}
          maxLength={20}
          placeholder={
            tags.length >= 10 ? '最多 10 个标签' : '回车添加，如：旅行、报销'
          }
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add(input);
            }
          }}
        />
      </label>
      {tags.length > 0 && (
        <div className="tag-chips">
          {tags.map((tag) => (
            <button
              key={tag}
              data-testid={`finance-tx-tag-${tag}`}
              onClick={() => onChange(tags.filter((item) => item !== tag))}
            >
              {tag} ×
            </button>
          ))}
        </div>
      )}
      {available.length > 0 && (
        <div className="amount-chips">
          {available.map((tag) => (
            <button key={tag} onClick={() => add(tag)}>
              {tag}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
