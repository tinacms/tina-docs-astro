import { assertApiEmbeds, resolveEmbed, withApiContext } from './api-embeds';
import { endpointMarkdown } from './api-markdown';
import type { ApiSchema } from './api-schema';
import { type FileNode, fileTree } from './file-tree';
import { fence } from './markdown-fence';

type Node = {
  type: string;
  text?: string;
  url?: string;
  alt?: string;
  lang?: string;
  value?: string;
  name?: string;
  props?: Record<string, unknown>;
  children?: Node[];
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  strikethrough?: boolean;
};

type Doc = { title: string; body?: unknown };

const kids = (content: unknown): Node[] => {
  if (Array.isArray(content)) return content as Node[];
  return (content as { children?: Node[] } | null | undefined)?.children ?? [];
};

/** Node types `block()` renders as a block; headings are matched separately. */
const BLOCK = new Set([
  'p',
  'ul',
  'ol',
  'table',
  'blockquote',
  'code_block',
  'hr',
  'mdxJsxFlowElement',
]);
const isBlock = (node: Node) =>
  BLOCK.has(node.type) || /^h[1-6]$/.test(node.type);

function inline(nodes: Node[]): string {
  return nodes
    .map((node) => {
      if (node.type === 'text') {
        let out = node.text ?? '';
        if (!out) return '';
        if (node.code) out = `\`${out}\``;
        if (node.bold) out = `**${out}**`;
        if (node.italic) out = `_${out}_`;
        if (node.strikethrough) out = `~~${out}~~`;
        return out;
      }
      if (node.type === 'a')
        return `[${inline(node.children ?? [])}](${node.url ?? ''})`;
      if (node.type === 'img') return `![${node.alt ?? ''}](${node.url ?? ''})`;
      if (node.type === 'break') return '\n';
      return inline(node.children ?? []);
    })
    .join('');
}

const indent = (text: string, pad: string) =>
  text
    .split('\n')
    .map((line) => (line ? pad + line : pad.trimEnd()))
    .join('\n');

function list(node: Node, ordered: boolean): string {
  return (node.children ?? [])
    .map((item, i) => {
      const marker = ordered ? `${i + 1}. ` : '- ';
      const body = (item.children ?? [])
        .map((child) =>
          child.type === 'ul' || child.type === 'ol'
            ? `\n${indent(block(child), '  ')}`
            : inline(child.children ?? [child])
        )
        .join('');
      return marker + body;
    })
    .join('\n');
}

/**
 * A GFM pipe table. The first row with cells is the header (the parser has no
 * `th`). Cell text is one line with `|` escaped, so it stays in its cell.
 */
function table(node: Node): string {
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const [header, ...body] = (node.children ?? [])
    .map((tr) =>
      (tr.children ?? []).map((cell) =>
        inline([cell]).replaceAll('\n', ' ').replaceAll('|', '\\|').trim()
      )
    )
    .filter((cells) => cells.length > 0);
  if (!header) return '';
  return [header, header.map(() => '---'), ...body].map(row).join('\n');
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const richText = (value: unknown) => blocks(kids(value));
/** The tree's rows in page order, parents before their children. */
const flattenFileTree = (nodes: FileNode[]): FileNode[] =>
  nodes.flatMap((node) => [node, ...flattenFileTree(node.children)]);

const arr = (value: unknown) =>
  Array.isArray(value) ? (value as Record<string, unknown>[]) : [];

/** Plain-Markdown form of each embed. */
function embed(name: string, props: Record<string, unknown>): string {
  switch (name) {
    case 'apiReference':
      return (
        resolveEmbed(
          (props.schemas as ApiSchema[]) ?? [],
          text(props.schemaFile)
        )
          ?.endpoints.map(endpointMarkdown)
          .join('\n\n') ?? ''
      );
    case 'accordion':
      return `### ${text(props.heading)}\n\n${richText(props.docText)}`;
    case 'accordionBlock':
      return arr(props.accordionItems)
        .map((item) => `### ${text(item.heading)}\n\n${richText(item.docText)}`)
        .join('\n\n');
    case 'Callout':
      return indent(
        `**${text(props.variant) || 'note'}**\n\n${richText(props.body)}`,
        '> '
      );
    case 'cardGrid':
      return arr(props.cards)
        .map(
          (card) =>
            `- [${text(card.title)}](${text(card.link)}): ${text(card.description)}`
        )
        .join('\n');
    case 'codeTabs':
      return arr(props.tabs)
        .map(
          (tab) =>
            `#### ${text(tab.name)}\n\n${fence(text(tab.content).replaceAll('�', ' '), text(tab.language))}`
        )
        .join('\n\n');
    case 'fileStructure':
      // The same tree the page shows: two spaces per level, folders end in `/`.
      return (
        fence(
          flattenFileTree(fileTree(arr(props.fileStructure)))
            .map(
              (row) =>
                `${'  '.repeat(row.level)}${row.name}${row.isFolder ? '/' : ''}`
            )
            .join('\n')
        ) + (text(props.caption) ? `\n\n_${text(props.caption)}_` : '')
      );
    case 'imageEmbed': {
      const image = (props.image ?? {}) as Record<string, unknown>;
      const caption = text(props.caption);
      return `![${text(image.alt)}](${text(image.src)})${caption ? `\n\n_Figure: ${caption}_` : ''}`;
    }
    case 'recipe':
      return [
        text(props.title) && `### ${text(props.title)}`,
        text(props.description),
        fence(text(props.code).replaceAll('�', ' '), 'typescript'),
        arr(props.instruction)
          .map(
            (step, i) =>
              `${i + 1}. **${text(step.header)}**: ${text(step.itemDescription)}`
          )
          .join('\n'),
      ]
        .filter(Boolean)
        .join('\n\n');
    case 'scrollShowcase':
      return arr(props.showcaseItems)
        .map((item) => `### ${text(item.title)}\n\n${richText(item.content)}`)
        .join('\n\n');
    case 'typeDefinition':
      return arr(props.property)
        .map(
          (prop) =>
            `- \`${text(prop.name)}\` (${text(prop.type)}${prop.required ? ', required' : ''}${prop.experimental ? ', experimental' : ''}): ${richText(prop.description).replaceAll('\n', ' ')}`
        )
        .join('\n');
    case 'youtube':
      return `[${text(props.caption) || 'Video'}](${text(props.embedSrc)})`;
    default:
      return '';
  }
}

function block(node: Node): string {
  const heading = /^h([1-6])$/.exec(node.type);
  if (heading)
    return `${'#'.repeat(Number(heading[1]))} ${inline(node.children ?? [])}`;
  switch (node.type) {
    case 'p':
      return inline(node.children ?? []);
    case 'ul':
      return list(node, false);
    case 'ol':
      return list(node, true);
    case 'table':
      return table(node);
    case 'blockquote': {
      // Tina's parser gives a blockquote inline children (text, links, inline
      // HTML), not paragraphs. Render them inline unless one is a real block.
      const children = node.children ?? [];
      const body = children.some(isBlock) ? blocks(children) : inline(children);
      return body ? indent(body, '> ') : '';
    }
    case 'code_block':
      return fence(
        node.value ??
          (node.children ?? [])
            .map((line) => inline(line.children ?? []))
            .join('\n'),
        node.lang
      );
    case 'hr':
      return '---';
    case 'mdxJsxFlowElement':
      return embed(node.name ?? '', node.props ?? {});
    default:
      return '';
  }
}

function blocks(nodes: Node[]): string {
  return nodes.map(block).filter(Boolean).join('\n\n');
}

/** A docs page as Markdown, with every embed in plain-Markdown form. */
/** `where` names the page in a reference error; the title is the fallback. */
export function docToMarkdown(
  doc: Doc,
  schemas: ApiSchema[] = [],
  where = doc.title
) {
  assertApiEmbeds(doc.body, schemas, where);
  return `# ${doc.title}\n\n${blocks(kids(withApiContext(doc.body, schemas, false)))}\n`;
}
