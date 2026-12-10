import type { CsvPreview } from './types';

export function CsvPreviewTable({ preview }: { preview: CsvPreview }) {
  return (
    <div className="csv-preview">
      <table>
        <thead>
          <tr>
            {preview.headers.map((header, index) => (
              <th key={`${header}-${index}`}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {preview.headers.map((_, cellIndex) => (
                <td key={cellIndex}>{row[cellIndex] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ColumnSelect({
  label,
  headers,
  value,
  onChange,
  optional = false,
  testId,
}: {
  label: string;
  headers: string[];
  value: number | null;
  onChange: (value: number | null) => void;
  optional?: boolean;
  testId?: string;
}) {
  return (
    <label className="fin-field">
      <span>{label}</span>
      <select
        data-testid={testId}
        value={value ?? ''}
        onChange={(event) =>
          onChange(event.target.value === '' ? null : Number(event.target.value))
        }
      >
        {optional && <option value="">不使用</option>}
        {headers.map((header, index) => (
          <option key={`${header}-${index}`} value={index}>
            {header}
          </option>
        ))}
      </select>
    </label>
  );
}
