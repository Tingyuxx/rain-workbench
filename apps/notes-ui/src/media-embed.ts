import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { $node } from '@milkdown/kit/utils';

interface MarkdownNode {
  type?: string;
  url?: string;
  value?: string;
  title?: string | null;
  children?: MarkdownNode[];
}

const mediaEmbed = $node('media-embed', () => ({
  inline: true,
  group: 'inline',
  atom: true,
  draggable: false,
  selectable: true,
  attrs: {
    kind: { default: 'video' },
    url: { default: '' },
    title: { default: '' },
  },
  parseDOM: [
    {
      tag: 'span[data-media-embed]',
      getAttrs: (dom: HTMLElement) => ({
        kind: dom.getAttribute('data-media-kind') ?? 'video',
        url: dom.getAttribute('data-media-url') ?? '',
        title: dom.getAttribute('data-media-title') ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'span',
    {
      class: 'media-embed',
      'data-media-embed': '',
      'data-media-kind': node.attrs.kind as string,
      'data-media-url': node.attrs.url as string,
      'data-media-title': node.attrs.title as string,
      title: `打开：${node.attrs.title as string}`,
    },
    `▶ ${node.attrs.title as string}`,
  ],
  parseMarkdown: {
    match: (node: MarkdownNode) =>
      node.type === 'link' &&
      typeof node.url === 'string' &&
      node.url.startsWith('workbench-media://asset/videos/'),
    runner: (state, node, type) => {
      const link = node as MarkdownNode;
      const title = link.children?.[0]?.value?.trim() || '视频';
      state.addNode(type, {
        kind: 'video',
        url: link.url,
        title,
      });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'media-embed',
    runner: (state, node) => {
      const title = (node.attrs as { title: string }).title || '视频';
      const url = (node.attrs as { url: string }).url;
      state.addNode('link', [{ type: 'text', value: title }], undefined, {
        url,
        title,
      });
    },
  },
}));

export const mediaEmbedPlugins: MilkdownPlugin[] = [mediaEmbed];
export { mediaEmbed };
