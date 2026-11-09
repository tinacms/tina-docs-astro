import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parseMDX } from '@tinacms/mdx';
import { embedTemplates } from '../tina/templates/embeds';
import { docToMarkdown } from '../src/lib/markdown';
import { fileTreeRows } from '../src/lib/file-tree';
import { assertNavTargets } from '../src/lib/nav';
import { createNavigationCollection } from '../tina/collections/navigation-bar';
import {
  type VercelRoute,
  addNegotiationRoutes,
  addNegotiationRoutesToFile,
  markdownAcceptPattern,
  negotiationRoutes,
} from '../src/lib/negotiation';
import { isLocalPath } from '../src/lib/redirects';
import { prepareBody } from '../src/lib/rich-text';

const components = { Callout: () => null };
const embed = (name: string) => ({
  type: 'mdxJsxFlowElement',
  name,
  props: {},
  children: [],
});
const heading = (text: string, type = 'h2') => ({
  type,
  children: [{ type: 'text', text }],
});

test.describe('build guards', () => {
  test.afterEach(() => {
    delete process.env.CI;
  });

  test('an unknown embed fails the build in CI', () => {
    process.env.CI = 'true';
    expect(() =>
      prepareBody({ children: [embed('Mystery')] }, components)
    ).toThrow('Unknown embed "Mystery"');
  });

  test('an unknown embed is dropped outside CI', () => {
    delete process.env.CI;
    const { body } = prepareBody(
      { children: [embed('Mystery'), embed('Callout')] },
      components
    );
    expect(body.map((node) => (node as { name?: string }).name)).toEqual([
      'Callout',
    ]);
  });

  test('a navigation entry without a page fails the build', () => {
    const tree = [
      {
        kind: 'group' as const,
        title: 'Guides',
        children: [{ kind: 'page' as const, title: 'Gone', url: '/docs/gone' }],
      },
    ];
    expect(() => assertNavTargets(tree, new Set(['/docs']))).toThrow(
      'missing page: /docs/gone'
    );
    expect(() => assertNavTargets(tree, new Set(['/docs/gone']))).not.toThrow();
  });

  test('every page picker in a navigation collection names only its own docs collection', () => {
    const references: unknown[] = [];
    const walk = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (typeof node !== 'object' || node === null) return;
      if ('type' in node && node.type === 'reference') references.push(node);
      for (const value of Object.values(node)) walk(value);
    };
    walk(createNavigationCollection('navigationBarZh', 'Nav', 'p', 'docsZh'));
    // A page directly in a group, then in submenus 1, 2 and 3
    expect(references.length).toBeGreaterThanOrEqual(4);
    for (const reference of references) {
      expect(reference).toMatchObject({ collections: ['docsZh'] });
    }
  });

  test('heading ids stay unique when a generated id collides', () => {
    const { toc } = prepareBody(
      { children: ['A', 'A', 'A-1'].map((text) => heading(text)) },
      components
    );
    expect(toc.map((entry) => entry.id)).toEqual(['a', 'a-1', 'a-1-1']);
  });

  test('redirect paths must be plain local paths', () => {
    for (const ok of ['/docs', '/docs/a-b', '/']) {
      expect(isLocalPath(ok)).toBe(true);
    }
    for (const bad of [
      '//host',
      '/a/../b',
      '/..',
      '/a/./b',
      '/a b',
      '/a\\b',
      '/%2e%2e/x',
      'docs',
      '',
    ]) {
      expect(isLocalPath(bad)).toBe(false);
    }
  });

  test('every heading level becomes a Heading embed, with h2 and h3 in the contents', () => {
    const types = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
    const { body, toc } = prepareBody(
      { children: types.map((type) => heading(`Title ${type}`, type)) },
      components
    );
    expect(
      body.map((node) => (node as { props?: { level?: number } }).props?.level)
    ).toEqual([1, 2, 3, 4, 5, 6]);
    expect(toc.map((entry) => entry.level)).toEqual([2, 3]);
  });

  test('a file tree terminates for id-less folders and parent cycles', () => {
    expect(
      fileTreeRows([
        { name: 'src', type: 'folder' },
        { name: 'a.ts', type: 'file', parentId: 'x' },
      ])
    ).toEqual([{ name: 'src', isFolder: true, level: 0 }]);
    expect(
      fileTreeRows([
        { id: 'a', name: 'a', type: 'folder' },
        { id: 'b', name: 'b', type: 'folder', parentId: 'a' },
        { id: 'a', name: 'again', type: 'folder', parentId: 'b' },
        { name: 'f', type: 'file', parentId: 'a' },
      ]).map((row) => `${row.level}:${row.name}`)
    ).toEqual(['0:a', '1:b', '2:again', '3:f']);
  });
});

// Markdown tables are built with the real Tina parser, so a parser upgrade that
// changes the node shape fails here instead of silently dropping tables.
const bodyField = {
  name: 'body',
  type: 'rich-text',
  templates: embedTemplates,
} as Parameters<typeof parseMDX>[1];
const parse = (source: string) =>
  parseMDX(source, bodyField, (url) => url) as { children: TableNode[] };
type TableNode = { type: string; children?: TableNode[]; text?: string };
const toMarkdown = (source: string) =>
  docToMarkdown({ title: 'T', body: parse(source) });
/** Each row of the first table in the parsed Markdown, as plain cell text. */
const tableRows = (markdown: string) => {
  const tables = parse(markdown).children.filter((n) => n.type === 'table');
  expect(tables).toHaveLength(1);
  const plain = (n: TableNode): string =>
    n.text ?? (n.children ?? []).map(plain).join('');
  return (tables[0]?.children ?? []).map((tr) =>
    (tr.children ?? []).map(plain)
  );
};

test.describe('tables in Markdown output', () => {
  test('a pipe table survives the round trip', () => {
    const out = toMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    expect(out).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |');
    expect(tableRows(out)).toEqual([
      ['A', 'B'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  test('a | in a cell stays in its cell', () => {
    const out = toMarkdown('| A | B |\n| --- | --- |\n| x \\| y | `a\\|b` |');
    expect(out).toContain('| x \\| y | `a\\|b` |');
    expect(tableRows(out)).toEqual([
      ['A', 'B'],
      ['x | y', 'a|b'],
    ]);
  });

  test('bold, italic, code, links and images keep their Markdown form', () => {
    const out = toMarkdown(
      '| A |\n| --- |\n| **b** _i_ `c` [l](/x) ![alt](/y.png) |'
    );
    expect(out).toContain('| **b** _i_ `c` [l](/x) ![alt](/y.png) |');
  });

  test('an empty cell is exactly two spaces', () => {
    const out = toMarkdown('| A | B |\n| --- | --- |\n| 1 |  |');
    expect(out).toContain('\n| 1 |  |');
    expect(tableRows(out)[1]).toEqual(['1', '']);
  });

  test('a newline in a cell becomes one space', () => {
    const out = toMarkdown('| A |\n| --- |\n| a&#10;b |');
    expect(out).toContain('\n| a b |');
  });

  test('a header-only table emits the header and separator', () => {
    const out = toMarkdown('| A | B |\n| --- | --- |');
    expect(out).toBe('# T\n\n| A | B |\n| --- | --- |\n');
  });

  test('a table with no rows, or only empty rows, emits nothing', () => {
    const para = { type: 'p', children: [{ type: 'text', text: 'x' }] };
    for (const children of [[], [{ type: 'tr', children: [] }]]) {
      expect(
        docToMarkdown({
          title: 'T',
          body: { children: [para, { type: 'table', children }, para] },
        })
      ).toBe('# T\n\nx\n\nx\n');
    }
  });

  test('a table inside a Callout is quoted line by line', () => {
    const out = toMarkdown(
      '<Callout\n  variant="note"\n  body={<>\n| A | B |\n| --- | --- |\n| 1 | 2 |\n</>}\n/>'
    );
    expect(out).toContain('> | A | B |\n> | --- | --- |\n> | 1 | 2 |');
  });

  test('a table inside accordion, accordionBlock and scrollShowcase sits under its heading', () => {
    const cell = '| A |\n| --- |\n| 1 |';
    const out = toMarkdown(
      [
        `<accordion\n  heading="One"\n  docText={<>\n${cell}\n</>}\n/>`,
        `<accordionBlock\n  accordionItems={[{ heading: "Two", docText: "${cell.replaceAll('\n', '\\n')}" }]}\n/>`,
        `<scrollShowcase\n  showcaseItems={[{ title: "Three", content: "${cell.replaceAll('\n', '\\n')}" }]}\n/>`,
      ].join('\n\n')
    );
    for (const title of ['One', 'Two', 'Three']) {
      expect(out).toContain(`### ${title}\n\n| A |\n| --- |\n| 1 |`);
    }
  });
});

// Checks the generated routes against our model of Vercel's router (first
// src+has match wins, `continue` routes only add headers, `has.value` anchored
// with no flags), not Vercel itself. Live behaviour needs a deployment.
const simulate = (routes: VercelRoute[], path: string, accept?: string) => {
  const headers: Record<string, string> = {};
  for (const r of routes) {
    if (!r.src || !new RegExp(r.src).test(path)) continue;
    if (
      r.has &&
      !r.has.every((h) => new RegExp(`^(?:${h.value})$`).test(accept ?? ''))
    )
      continue;
    if (r.continue) {
      Object.assign(headers, r.headers);
      continue;
    }
    return { dest: path.replace(new RegExp(r.src), r.dest ?? ''), headers };
  }
  return { dest: undefined, headers };
};

test.describe('Accept: text/markdown routes', () => {
  const routes = negotiationRoutes();
  const md = 'text/markdown';
  const dest = (path: string, accept = md) =>
    simulate(routes, path, accept).dest;

  test('docs URLs map to their .md twin', () => {
    expect(dest('/docs')).toBe('/docs/index.md');
    expect(dest('/docs/')).toBe('/docs/index.md');
    expect(dest('/docs/zh')).toBe('/docs/zh/index.md');
    expect(dest('/docs/zh/')).toBe('/docs/zh/index.md');
    expect(dest('/docs/a/b')).toBe('/docs/a/b.md');
    expect(dest('/docs/a/b/')).toBe('/docs/a/b.md');
    expect(dest('/docs/zh/a')).toBe('/docs/zh/a.md');
    expect(dest('/docs/zh-guide')).toBe('/docs/zh-guide.md');
  });

  test('files and other paths are never rewritten', () => {
    for (const p of [
      '/docs/a.md',
      '/docs/a/file.png',
      '/other',
      '/docsx',
      '/docs-old',
    ]) {
      expect(dest(p)).toBeUndefined();
    }
  });

  test('only a markdown-preferring Accept header rewrites', () => {
    const yes = [
      'text/markdown',
      'text/markdown, text/html, */*',
      'text/markdown, */*',
      'text/markdown; charset=utf-8',
      'text/plain, text/markdown',
    ];
    const no = [
      'text/html, text/markdown',
      '*/*',
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'text/markdown;q=0, */*',
      'application/json',
      '',
      'Text/Markdown',
    ];
    for (const a of yes) {
      expect(dest('/docs/a', a), a).toBe('/docs/a.md');
      expect(new RegExp(markdownAcceptPattern).test(a), `as-is ${a}`).toBe(
        true
      );
    }
    for (const a of no) {
      expect(dest('/docs/a', a), a).toBeUndefined();
      expect(new RegExp(markdownAcceptPattern).test(a), `as-is ${a}`).toBe(
        false
      );
    }
  });

  test('Vary: Accept covers /docs and below, not siblings', () => {
    const vary = (p: string) => simulate(routes, p, 'text/html').headers.Vary;
    for (const p of ['/docs', '/docs/a', '/docs/a.md', '/docs/zh/a']) {
      expect(vary(p), p).toBe('Accept');
    }
    for (const p of ['/other', '/docsx']) expect(vary(p), p).toBeUndefined();
  });

  test('a new locale gets its index route', () => {
    const extra = negotiationRoutes({
      en: { prefix: '/docs' },
      fr: { prefix: '/docs/fr' },
    });
    expect(simulate(extra, '/docs/fr', md).dest).toBe('/docs/fr/index.md');
  });
});

test.describe('config.json transform', () => {
  const adapter = [
    { src: '^/docs/r/deploy$', status: 302 },
    { src: '^/_astro/.*$', continue: true },
    { handle: 'filesystem' },
    { src: '^/.*$', dest: '/404.html', status: 404 },
  ];
  const text = JSON.stringify({ version: 3, routes: adapter });

  test('inserts before filesystem, keeps adapter routes, is idempotent', () => {
    const once = addNegotiationRoutes(text);
    const routes = JSON.parse(once).routes as VercelRoute[];
    const fs = routes.findIndex((r) => r.handle === 'filesystem');
    expect(routes.slice(0, 2)).toEqual(adapter.slice(0, 2));
    expect(routes.slice(2, fs)).toEqual(negotiationRoutes());
    expect(routes.slice(fs)).toEqual(adapter.slice(2));
    expect(addNegotiationRoutes(once)).toBe(once);
  });

  test('bad input throws and leaves the file unchanged', () => {
    expect(() => addNegotiationRoutes('{nope')).toThrow('not valid JSON');
    expect(() => addNegotiationRoutes('{"routes":[]}')).toThrow('filesystem');
    const dir = mkdtempSync(join(tmpdir(), 'neg-'));
    expect(() => addNegotiationRoutesToFile(join(dir, 'missing.json'))).toThrow(
      'not found'
    );
    const file = join(dir, 'config.json');
    writeFileSync(file, '{"routes":[]}');
    expect(() => addNegotiationRoutesToFile(file)).toThrow('filesystem');
    expect(readFileSync(file, 'utf8')).toBe('{"routes":[]}');
  });
});
