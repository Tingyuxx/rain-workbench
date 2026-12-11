const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDateLabel(date: string): string {
  const parsed = parseDateKey(date);
  return `${parsed.getMonth() + 1} 月 ${parsed.getDate()} 日 · 周${
    WEEKDAY_NAMES[parsed.getDay()]
  }`;
}
