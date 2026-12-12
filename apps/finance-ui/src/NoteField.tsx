interface NoteFieldProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
}

/** 突出的「用途/备注」输入 + 常用备注快捷。 */
export function NoteField({ value, onChange, suggestions }: NoteFieldProps) {
  const items = suggestions
    .filter((item) => item && item !== value)
    .slice(0, 6);

  return (
    <div className="note-field">
      <label className="fin-field note-prominent">
        <span>用途 / 备注</span>
        <input
          data-testid="finance-tx-note"
          value={value}
          maxLength={200}
          placeholder="这笔钱花在什么上？如：午餐、打车"
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {items.length > 0 && (
        <div className="amount-chips note-chips">
          {items.map((item) => (
            <button key={item} onClick={() => onChange(item)}>
              {item}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
