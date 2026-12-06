export interface OutlineItem {
  level: number;
  text: string;
}

function cleanHeading(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^[\]]+)\]\]/g, '$1')
    .replace(/[*_`~]/g, '')
    .trim();
}

// 从 Markdown 提取标题，跳过代码块里的 # 行
export function parseOutline(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const lines = markdown.split(/\r?\n/);
  let fenceChar = '';

  for (const line of lines) {
    const fence = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      const char = fence[1][0];
      if (!fenceChar) fenceChar = char;
      else if (fenceChar === char) fenceChar = '';
      continue;
    }
    if (fenceChar) continue;

    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    const text = cleanHeading(match[2]);
    if (!text) continue;
    items.push({ level: match[1].length, text });
    if (items.length >= 200) break;
  }

  return items;
}
