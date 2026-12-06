import { remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { $node, $prose, $remark } from '@milkdown/kit/utils';

const WIKI_LINK = /\[\[([^[\]\n]{1,200})\]\]/g;

interface MarkdownNode {
  type?: string;
  value?: string;
  children?: MarkdownNode[];
}

function visitText(
  node: MarkdownNode,
  visit: (parent: MarkdownNode[], index: number, text: MarkdownNode) => void,
): void {
  const children = node.children;
  if (!Array.isArray(children)) return;

  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    if (child.type === 'text' && typeof child.value === 'string') {
      visit(children, index, child);
    } else {
      visitText(child, visit);
    }
  }
}

const remarkWikiLink = $remark('remarkWikiLink', () => () => (tree: MarkdownNode) => {
  visitText(tree, (parent, index, textNode) => {
    const value = textNode.value ?? '';
    if (!value.includes('[[')) return;

    const parts: MarkdownNode[] = [];
    let cursor = 0;

    for (const match of value.matchAll(WIKI_LINK)) {
      const start = match.index ?? 0;
      const title = match[1].trim();
      if (start > cursor) {
        parts.push({ type: 'text', value: value.slice(cursor, start) });
      }
      if (title) {
        parts.push({ type: 'wikiLink', value: title });
      } else {
        parts.push({ type: 'text', value: match[0] });
      }
      cursor = start + match[0].length;
    }

    if (!parts.length) return;
    if (cursor < value.length) {
      parts.push({ type: 'text', value: value.slice(cursor) });
    }
    parent.splice(index, 1, ...parts);
  });
});

const wikiLinkNode = $node('wiki-link', () => ({
  inline: true,
  group: 'inline',
  atom: true,
  draggable: false,
  selectable: true,
  attrs: { title: {} },
  parseDOM: [
    {
      tag: 'span[data-wiki-link]',
      getAttrs: (dom: HTMLElement) => ({
        title: dom.getAttribute('data-wiki-title') ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'span',
    {
      class: 'wiki-link',
      'data-wiki-link': '',
      'data-wiki-title': node.attrs.title as string,
      title: `打开「${node.attrs.title as string}」`,
    },
    `[[${node.attrs.title as string}]]`,
  ],
  parseMarkdown: {
    match: (node: MarkdownNode) => node.type === 'wikiLink',
    runner: (state, node, type) => {
      const title = String((node as MarkdownNode).value ?? '').trim();
      state.addNode(type, { title });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'wiki-link',
    runner: (state, node) => {
      const title = (node.attrs as { title: string }).title;
      state.addNode('wikiLink', undefined, title);
    },
  },
}));

// 输入或粘贴 `[[标题]]` 后自动转成可点击的双链节点
const wikiLinkInput = $prose((ctx) => {
  const type = wikiLinkNode.type(ctx);

  return new Plugin({
    key: new PluginKey('wiki-link-input'),
    appendTransaction: (transactions, _oldState, newState) => {
      if (!transactions.some((tr) => tr.docChanged)) return null;

      const replacements: Array<{
        from: number;
        to: number;
        title: string;
      }> = [];

      newState.doc.descendants((node, pos) => {
        if (node.type === type) return false;
        if (!node.isText) return true;
        if (node.marks.some((mark) => mark.type.name === 'inlineCode')) {
          return true;
        }
        if (newState.doc.resolve(pos).parent.type.name === 'code_block') {
          return true;
        }

        const text = node.text ?? '';
        if (!text.includes('[[')) return true;

        for (const match of text.matchAll(WIKI_LINK)) {
          const title = match[1].trim();
          if (!title) continue;
          const from = pos + (match.index ?? 0);
          replacements.push({
            from,
            to: from + match[0].length,
            title,
          });
        }
        return true;
      });

      if (!replacements.length) return null;

      const tr = newState.tr;
      for (const item of replacements.reverse()) {
        tr.replaceWith(item.from, item.to, type.create({ title: item.title }));
      }
      return tr;
    },
  });
});

export const wikiLinkPlugins: MilkdownPlugin[] = [
  ...remarkWikiLink,
  wikiLinkNode,
  wikiLinkInput,
];

interface StringifyOptions {
  handlers?: Record<string, (node: { value?: string }) => string>;
}

// 让 remark 原样输出 [[标题]]，避免把方括号转义成 \[\[
export function configureWikiLinkSerialization(ctx: Ctx): void {
  const options = ctx.get(remarkStringifyOptionsCtx) as StringifyOptions;
  ctx.set(remarkStringifyOptionsCtx, {
    ...options,
    handlers: {
      ...(options.handlers ?? {}),
      wikiLink: (node: { value?: string }) => `[[${node.value ?? ''}]]`,
    },
  } as never);
}
