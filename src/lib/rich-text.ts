import type {
  CustomComponentsMap,
  TinaRichTextNode,
} from '@tinacms/astro/types';
import { layoutIds } from './layout-ids';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type Toc = { id: string; text: string; level: 2 | 3 }[];

type AnyNode = {
  type: string;
  name?: string;
  text?: string;
  props?: Record<string, unknown>;
  children?: AnyNode[];
};

const rootChildren = (content: unknown): AnyNode[] => {
  if (Array.isArray(content)) return content as AnyNode[];
  const root = content as { children?: AnyNode[] } | null | undefined;
  return root?.children ?? [];
};

const textOf = (node: AnyNode): string =>
  node.text ?? (node.children ?? []).map(textOf).join('');

/** GitHub-style slug that keeps non-Latin letters and digits. */
export const slugify = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'section';

const headingLevel = (type: string): HeadingLevel | null => {
  const level = /^h([1-6])$/.exec(type)?.[1];
  return level ? (Number(level) as HeadingLevel) : null;
};

/**
 * Replaces heading nodes with `Heading` embeds that carry a unique id, and
 * returns the table of contents for the same ids.
 */
export function prepareBody(
  content: unknown,
  components: CustomComponentsMap
): { body: TinaRichTextNode[]; toc: Toc } {
  // Layout ids are taken from the start, so a heading such as "Content" gets
  // `content-1` and never shadows the skip link target.
  const used = new Set<string>(Object.values(layoutIds));
  const toc: Toc = [];

  const walk = (nodes: AnyNode[]): AnyNode[] =>
    nodes.flatMap((node): AnyNode[] => {
      if (
        node.type === 'mdxJsxFlowElement' ||
        node.type === 'mdxJsxTextElement'
      ) {
        if (!node.name || !(node.name in components)) {
          if (process.env.CI) {
            throw new Error(`Unknown embed "${node.name}" in rich-text body`);
          }
          return [];
        }
        return [node];
      }
      const level = headingLevel(node.type);
      if (level) {
        const text = textOf(node);
        const base = slugify(text);
        let id = base;
        for (let n = 1; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        if (level === 2 || level === 3) toc.push({ id, text, level });
        return [
          {
            type: 'mdxJsxFlowElement',
            name: 'Heading',
            props: { level, id, text, content: node.children },
            children: [],
          },
        ];
      }
      return [node];
    });

  return { body: walk(rootChildren(content)) as TinaRichTextNode[], toc };
}

const EXCERPT_LIMIT = 140;
const BREAK_PUNCTUATION = new Set(['。', '，', '；', '！', '？', '、']);

/** Text of an inline run: link text is kept, URLs and inline embeds add nothing. */
const inlineText = (node: AnyNode): string =>
  node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement'
    ? ''
    : (node.text ?? (node.children ?? []).map(inlineText).join(''));

/**
 * A plain-text summary of the first top-level paragraphs, at most 140 code
 * points including a trailing `…`. Headings, lists, code, tables, quotes and
 * embeds are skipped. Returns `undefined` when the body has no paragraph text.
 */
export function excerptOf(content: unknown): string | undefined {
  let text = '';
  for (const node of rootChildren(content)) {
    if (node.type !== 'p') continue;
    const paragraph = inlineText(node).replace(/\s+/g, ' ').trim();
    if (!paragraph) continue;
    text = text ? `${text} ${paragraph}` : paragraph;
    if (Array.from(text).length > EXCERPT_LIMIT) break;
  }
  if (!text) return undefined;

  const chars = Array.from(text);
  if (chars.length <= EXCERPT_LIMIT) return text;

  // Leave one slot for the ellipsis, then back up to the last natural break.
  for (let i = EXCERPT_LIMIT - 1; i > 0; i--) {
    const char = chars[i];
    if (/\s/.test(char)) return `${chars.slice(0, i).join('')}…`;
    if (i < EXCERPT_LIMIT - 1 && BREAK_PUNCTUATION.has(char)) {
      return `${chars.slice(0, i + 1).join('')}…`;
    }
  }
  return `${chars.slice(0, EXCERPT_LIMIT - 1).join('')}…`;
}
