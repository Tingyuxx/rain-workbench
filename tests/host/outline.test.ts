import { describe, expect, it } from 'vitest';
import { parseOutline } from '../../apps/notes-ui/src/outline';

describe('notes outline', () => {
  it('extracts heading levels and cleans inline markdown', () => {
    const outline = parseOutline(
      [
        '# 第一章 **重点**',
        '',
        '正文',
        '## 1.1 [链接](https://example.com)',
        '### `代码` 与 [[双链]]',
      ].join('\n'),
    );

    expect(outline).toEqual([
      { level: 1, text: '第一章 重点' },
      { level: 2, text: '1.1 链接' },
      { level: 3, text: '代码 与 双链' },
    ]);
  });

  it('ignores headings inside fenced code blocks', () => {
    const outline = parseOutline(
      ['# 真标题', '```md', '# 代码里的标题', '```', '## 另一个标题'].join(
        '\n',
      ),
    );

    expect(outline).toEqual([
      { level: 1, text: '真标题' },
      { level: 2, text: '另一个标题' },
    ]);
  });

  it('ignores lines without a space after hashes', () => {
    expect(parseOutline('#没有空格\n####### 七级')).toEqual([]);
  });
});
