import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { parseMDX } from '@tinacms/mdx';
import { embedTemplates } from '../tina/templates/embeds';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { lazyField } from '../tina/admin-fields/lazy-field';
import { parseSwaggerJson } from '../tina/admin-fields/swagger-parser';
import { docToMarkdown } from '../src/lib/markdown';
import { endpointMarkdown } from '../src/lib/api-markdown';
import type { Endpoint } from '../src/lib/api-schema';
import { markdownUrlOf } from '../src/lib/routes';
import { type FileNode, fileTree } from '../src/lib/file-tree';
import { assertNavTargets } from '../src/lib/nav';
import { createNavigationCollection } from '../tina/collections/navigation-bar';
import { docOption } from '../tina/admin-fields/doc-option';
import {
  type VercelRoute,
  addNegotiationRoutes,
  addNegotiationRoutesToFile,
  markdownAcceptPattern,
  negotiationRoutes,
} from '../src/lib/negotiation';
import { addNotFoundRoutes, notFoundRoutes } from '../src/lib/not-found';
import {
  isLocalPath,
  redirectPathError,
  redirectSourceError,
} from '../src/lib/redirect-rules';
import { assertDocPaths } from '../src/lib/routes';
import { prepareBody } from '../src/lib/rich-text';
import { siteColorsCss } from '../src/lib/site-colors';
import { robotsTxt, siteUrlWarning } from '../src/lib/site-url';
import {
  createLastUpdated,
  historyTitle,
  relativeTime,
} from '../src/lib/github';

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

  test('a doc file name no page URL can be made from fails the build', () => {
    const dir = 'content/docs';
    expect(() =>
      assertDocPaths(dir, ['index.mdx', 'guides/a_b-1.mdx', 'zh/文档.mdx'])
    ).not.toThrow();
    for (const bad of [
      'guides/release notes v2.0.mdx',
      'guides/a.b.mdx',
      'guides/page.md',
    ]) {
      expect(() => assertDocPaths(dir, ['index.mdx', bad])).toThrow(
        `Rename: ${dir}/${bad}`
      );
    }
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

  test('heading ids never take an id the layout uses', () => {
    const { toc } = prepareBody(
      {
        children: ['Content', 'Mobile Nav', 'Theme name', 'Install'].map(
          (text) => heading(text)
        ),
      },
      components
    );
    expect(toc.map((entry) => entry.id)).toEqual([
      'content-1',
      'mobile-nav-1',
      'theme-name-1',
      'install',
    ]);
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

  test('a new Callout starts with rich-text body text, not a string', () => {
    const callout = embedTemplates.find((t) => t.name === 'Callout');
    const body = (callout?.ui?.defaultItem as { body?: unknown })?.body;
    expect(body).toEqual({
      type: 'root',
      children: [
        { type: 'p', children: [{ type: 'text', text: 'This is a callout' }] },
      ],
    });
  });

  test('the navigation page picker lists pages by title, with the path underneath', () => {
    const html = renderToString(
      docOption(
        { title: 'Install' },
        { path: 'content/docs/getting-started/installation.mdx' }
      )
    );
    expect(html).toContain('Install');
    expect(html).toContain('content/docs/getting-started/installation.mdx');
    expect(renderToString(docOption({}, { path: 'a.mdx' }))).toBe(
      '<span>a.mdx</span>'
    );
  });

  test('the settings form rejects the redirects the build rejects', () => {
    expect(redirectPathError('/docs/a')).toBeUndefined();
    for (const bad of [undefined, '', 'docs', '//host', '/a/../b', '/a b']) {
      expect(redirectPathError(bad)).toBeTruthy();
    }
    const form = {
      redirects: [{ source: '/old' }, { source: '/old' }, { source: '/new' }],
    };
    expect(redirectSourceError('/old', form)).toBe(
      'Another redirect has this source'
    );
    expect(redirectSourceError('/new', form)).toBeUndefined();
    expect(redirectSourceError('//host', form)).toBeTruthy();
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
    const flat = (nodes: FileNode[]): string[] =>
      nodes.flatMap((n) => [`${n.level}:${n.name}`, ...flat(n.children)]);
    expect(
      fileTree([
        { name: 'src', type: 'folder' },
        { name: 'a.ts', type: 'file', parentId: 'x' },
      ])
    ).toEqual([{ name: 'src', isFolder: true, level: 0, children: [] }]);
    expect(
      flat(
        fileTree([
          { id: 'a', name: 'a', type: 'folder' },
          { id: 'b', name: 'b', type: 'folder', parentId: 'a' },
          { id: 'a', name: 'again', type: 'folder', parentId: 'b' },
          { name: 'f', type: 'file', parentId: 'a' },
        ])
      )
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

test.describe('Markdown output structure', () => {
  test('a blockquote keeps its text, formatting and links', () => {
    const out = toMarkdown(
      '> Quoted **bold** and [a link](/x).\n> Second line.'
    );
    expect(out).toContain(
      '> Quoted **bold** and [a link](/x).\n> Second line.'
    );
    const quote = parse(out).children.find((n) => n.type === 'blockquote');
    expect(quote?.children?.map((n) => n.text ?? '').join('')).toContain(
      'Second line.'
    );
  });

  test('a blockquote with inline HTML keeps its text', () => {
    const out = toMarkdown('> Press <kbd>Ctrl</kbd> to copy.');
    expect(out).toMatch(/^> Press .*to copy\.$/m);
  });

  test('a fence is longer than any backtick run in the code', () => {
    const inner = '```js\nconst a = 1;\n```';
    const out = toMarkdown(`\`\`\`\`md\n${inner}\n\`\`\`\`\n\nAfter.`);
    expect(out).toContain(`\`\`\`\`md\n${inner}\n\`\`\`\``);
    // Re-parsed, the code is intact and the paragraph after it is not code.
    const nodes = parse(out).children;
    const code = nodes.find((n) => n.type === 'code_block') as
      | { value?: string }
      | undefined;
    expect(code?.value).toBe(inner);
    expect(nodes.at(-1)?.type).toBe('p');
  });

  test('a code block with a five-backtick run gets a six-backtick fence', () => {
    const body = {
      children: [{ type: 'code_block', lang: 'md', value: 'a ````` b' }],
    };
    expect(docToMarkdown({ title: 'T', body })).toBe(
      '# T\n\n``````md\na ````` b\n``````\n'
    );
  });

  test('a file structure keeps its nesting', () => {
    const out = toMarkdown(
      [
        '<fileStructure',
        '  fileStructure={[',
        '    { id: "1", name: "src", type: "folder" },',
        '    { id: "2", name: "pages", type: "folder", parentId: "1" },',
        '    { id: "3", name: "index.astro", type: "file", parentId: "2" },',
        '    { id: "4", name: "package.json", type: "file" }',
        '  ]}',
        '  caption="A tree"',
        '/>',
      ].join('\n')
    );
    expect(out).toContain(
      '```\nsrc/\n  pages/\n    index.astro\npackage.json\n```\n\n_A tree_'
    );
  });

  test('an endpoint lists its schema fields, nested, and its example', () => {
    const endpoint: Endpoint = {
      id: 'POST:/items',
      method: 'POST',
      path: '/items',
      tags: [],
      parameters: [],
      requestBody: {
        required: true,
        content: ['application/json', 'application/xml'].map((contentType) => ({
          contentType,
          schema: {
            type: 'object',
            properties: [
              { name: 'name', required: true, schema: { type: 'string' } },
              {
                name: 'owner',
                required: false,
                schema: {
                  type: 'object',
                  properties: [
                    {
                      name: 'email',
                      required: false,
                      schema: { type: 'string', format: 'email' },
                    },
                  ],
                },
              },
              {
                name: 'children',
                required: false,
                schema: {
                  type: 'Node[]',
                  items: { type: 'Node', ref: 'Node', recursive: true },
                },
              },
            ],
          },
        })),
      },
      responses: [
        {
          status: '201',
          description: 'Created',
          content: [
            {
              contentType: 'application/json',
              schema: { type: 'string', enumValues: ['a', 'b'] },
              example: { id: 'abc' },
            },
          ],
        },
      ],
    };
    expect(endpointMarkdown(endpoint)).toBe(
      [
        '### POST /items',
        '',
        '**Request body** (required)',
        '- `application/json`, `application/xml`: object',
        '  - `name` (string, required)',
        '  - `owner` (object)',
        '    - `email` (string (email))',
        '  - `children` (Node[]) (recursive: see `Node`)',
        '',
        '**Responses**',
        '- `201` – Created',
        '  - `application/json`: string, enum: a, b',
        '',
        '    ```json',
        '    {',
        '      "id": "abc"',
        '    }',
        '    ```',
      ].join('\n')
    );
  });

  test('the Markdown URL is the page URL plus .md, the index included', () => {
    expect(markdownUrlOf('en', 'index.mdx')).toBe('/docs.md');
    expect(markdownUrlOf('zh', 'index.mdx')).toBe('/docs/zh.md');
    expect(markdownUrlOf('en', 'a/index.mdx')).toBe('/docs/a.md');
    expect(markdownUrlOf('en', 'a/b.mdx')).toBe('/docs/a/b.md');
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
    expect(dest('/docs')).toBe('/docs.md');
    expect(dest('/docs/')).toBe('/docs.md');
    expect(dest('/docs/zh')).toBe('/docs/zh.md');
    expect(dest('/docs/zh/')).toBe('/docs/zh.md');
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
    expect(simulate(extra, '/docs/fr', md).dest).toBe('/docs/fr.md');
  });
});

test.describe('locale 404 routes', () => {
  const adapter = [
    { src: '^/_astro/.*$', continue: true },
    { handle: 'filesystem' },
    { src: '^/tina-island/([^/]+?)/?$', dest: '_render' },
    { src: '^/.*$', dest: '/404.html', status: 404 },
  ];
  const text = JSON.stringify({ version: 3, routes: adapter });
  const notFound = (config: string, path: string) => {
    const routes = JSON.parse(config).routes as VercelRoute[];
    const after = routes.slice(
      routes.findIndex((r) => r.handle === 'filesystem') + 1
    );
    return after.find((r) => r.src && new RegExp(r.src).test(path))?.dest;
  };

  test('a missing URL gets its locale 404, other paths the default', () => {
    const config = addNotFoundRoutes(text);
    expect(notFound(config, '/docs/zh/nope')).toBe('/docs/zh/404/index.html');
    expect(notFound(config, '/docs/zh')).toBe('/docs/zh/404/index.html');
    expect(notFound(config, '/docs/nope')).toBe('/404.html');
    expect(notFound(config, '/docs/zh-guide')).toBe('/404.html');
    expect(notFound(config, '/tina-island/doc')).toBe('_render');
  });

  test('inserts before the catch-all only, is idempotent, rejects other shapes', () => {
    const once = addNotFoundRoutes(text);
    const routes = JSON.parse(once).routes as VercelRoute[];
    expect(routes.slice(0, 3)).toEqual(adapter.slice(0, 3));
    expect(routes.slice(3, -1)).toEqual(notFoundRoutes());
    expect(routes.at(-1)).toEqual(adapter.at(-1));
    expect(addNotFoundRoutes(once)).toBe(once);
    expect(() => addNotFoundRoutes('{"routes":[]}')).toThrow('catch-all');
  });

  test('every non-default locale gets a route', () => {
    expect(
      notFoundRoutes({
        en: { prefix: '/docs' },
        zh: { prefix: '/docs/zh' },
        fr: { prefix: '/docs/fr' },
      }).map((r) => r.dest)
    ).toEqual(['/docs/zh/404/index.html', '/docs/fr/404/index.html']);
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

const TOKEN = 'ghp_secret_token_value';
const base = { GITHUB_TOKEN: TOKEN, GITHUB_OWNER: 'o', GITHUB_REPO: 'r' };
const api = 'https://api.github.com/repos/o/r/commits';

const commit = (name: string, date: string) => ({
  commit: { author: { name, date } },
  author: { login: 'wrong-login' },
});
const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), init);

/** Fake fetch answering from `reply`, recording each call. */
function setup(
  env: Record<string, string>,
  reply: (url: string) => Response | Promise<Response> = () => json([])
) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const warnings: string[] = [];
  const lastUpdatedOf = createLastUpdated({
    env,
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return reply(String(url));
    },
    warn: (message) => warnings.push(message),
  });
  return { lastUpdatedOf, calls, warnings };
}

const twoCommits = (url: string) =>
  url.includes('page=2')
    ? json([commit('Old', '2025-03-04T10:00:00Z')])
    : json([commit('New', '2026-09-06T10:00:00Z')], {
        headers: { link: `<${api}?path=x&per_page=1&page=2>; rel="last"` },
      });

test.describe('last updated from GitHub', () => {
  test('reads author and dates from the commit object, with a history link', async () => {
    const { lastUpdatedOf, calls } = setup(base, twoCommits);
    expect(await lastUpdatedOf('en', 'guides/a.mdx')).toEqual({
      author: 'New',
      updatedAt: '2026-09-06T10:00:00Z',
      createdAt: '2025-03-04T10:00:00Z',
      historyUrl:
        'https://github.com/o/r/commits/HEAD/content/docs/guides/a.mdx',
    });
    expect(calls).toHaveLength(2);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].url).toContain('path=content%2Fdocs%2Fguides%2Fa.mdx');
    expect(calls[0].url).toContain('per_page=1');
    expect(calls.every((call) => call.init?.signal)).toBe(true);
  });

  test('a one-commit file needs one call', async () => {
    const { lastUpdatedOf, calls } = setup(base, () =>
      json([commit('Solo', '2026-01-02T00:00:00Z')])
    );
    const result = await lastUpdatedOf('en', 'a.mdx');
    expect(result?.createdAt).toBe(result?.updatedAt);
    expect(calls).toHaveLength(1);
  });

  test('Vercel variables are the fallback and the SHA pins the ref', async () => {
    const { lastUpdatedOf, calls } = setup(
      {
        GITHUB_TOKEN: TOKEN,
        GITHUB_OWNER: '  ',
        VERCEL_GIT_REPO_OWNER: 'vo',
        VERCEL_GIT_REPO_SLUG: 'vr',
        VERCEL_GIT_COMMIT_SHA: 'abc123',
      },
      () => json([commit('A', '2026-01-02T00:00:00Z')])
    );
    const result = await lastUpdatedOf('en', 'a.mdx');
    expect(calls[0].url).toContain('/repos/vo/vr/commits');
    expect(calls[0].url).toContain('sha=abc123');
    expect(result?.historyUrl).toContain('/vo/vr/commits/abc123/');
  });

  test('a zh page uses the zh content folder', async () => {
    const { lastUpdatedOf, calls } = setup(base, twoCommits);
    const result = await lastUpdatedOf('zh', 'index.mdx');
    expect(calls[0].url).toContain('path=content%2Fdocs-zh%2Findex.mdx');
    expect(result?.historyUrl).toBe(
      'https://github.com/o/r/commits/HEAD/content/docs-zh/index.mdx'
    );
  });

  test('spaces and non-ASCII characters are percent-encoded', async () => {
    const { lastUpdatedOf, calls } = setup(base, () =>
      json([commit('A', '2026-01-02T00:00:00Z')])
    );
    const result = await lastUpdatedOf('en', 'my page/日本.mdx');
    expect(calls[0].url).toContain(
      'path=content%2Fdocs%2Fmy%20page%2F%E6%97%A5%E6%9C%AC.mdx'
    );
    expect(result?.historyUrl).toContain(
      '/content/docs/my%20page/%E6%97%A5%E6%9C%AC.mdx'
    );
  });

  for (const missing of ['GITHUB_TOKEN', 'GITHUB_OWNER', 'GITHUB_REPO']) {
    test(`without ${missing} nothing is fetched or warned`, async () => {
      const { lastUpdatedOf, calls, warnings } = setup({
        ...base,
        [missing]: ' ',
      });
      expect(await lastUpdatedOf('en', 'a.mdx')).toBeUndefined();
      expect(calls).toHaveLength(0);
      expect(warnings).toHaveLength(0);
    });
  }

  const failures: [string, (url: string) => Response | Promise<Response>][] = [
    ['401', () => json({}, { status: 401 })],
    ['404', () => json({}, { status: 404 })],
    ['500', () => json({}, { status: 500 })],
    [
      'network error',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
    [
      'timeout',
      () => {
        throw new DOMException('timed out', 'TimeoutError');
      },
    ],
    [
      'abort',
      () => {
        throw new DOMException('aborted', 'AbortError');
      },
    ],
    ['invalid JSON', () => new Response('<html>')],
    ['commit without author', () => json([{ commit: {} }])],
  ];
  for (const [name, reply] of failures) {
    test(`${name}: resolves undefined, warns once, then stops calling`, async () => {
      const { lastUpdatedOf, calls, warnings } = setup(base, reply);
      expect(await lastUpdatedOf('en', 'a.mdx')).toBeUndefined();
      expect(await lastUpdatedOf('en', 'b.mdx')).toBeUndefined();
      expect(calls).toHaveLength(1);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('o/r');
      expect(warnings[0]).not.toContain(TOKEN);
    });
  }

  test('an empty commit list is not a failure', async () => {
    const { lastUpdatedOf, calls, warnings } = setup(base);
    expect(await lastUpdatedOf('en', 'a.mdx')).toBeUndefined();
    expect(await lastUpdatedOf('en', 'b.mdx')).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(warnings).toHaveLength(0);
  });

  test('a failing second call keeps the result without createdAt, silently', async () => {
    const { lastUpdatedOf, warnings } = setup(base, (url) =>
      url.includes('page=2') ? json({}, { status: 500 }) : twoCommits(url)
    );
    const result = await lastUpdatedOf('en', 'a.mdx');
    expect(result?.author).toBe('New');
    expect(result?.createdAt).toBeUndefined();
    expect(warnings).toHaveLength(0);
  });

  test('a rel="last" link to another origin is not fetched', async () => {
    const { lastUpdatedOf, calls } = setup(base, () =>
      json([commit('New', '2026-09-06T10:00:00Z')], {
        headers: { link: '<https://evil.example/x?page=2>; rel="last"' },
      })
    );
    const result = await lastUpdatedOf('en', 'a.mdx');
    expect(calls).toHaveLength(1);
    expect(result?.createdAt).toBeUndefined();
  });

  test('the same path is fetched once, and the token never reaches the result', async () => {
    const { lastUpdatedOf, calls } = setup(base, twoCommits);
    const [a, b] = await Promise.all([
      lastUpdatedOf('en', 'a.mdx'),
      lastUpdatedOf('en', 'a.mdx'),
    ]);
    expect(a).toBe(b);
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(a)).not.toContain(TOKEN);
  });

  test('relativeTime picks the largest whole unit', () => {
    const now = new Date('2026-09-06T00:00:00Z');
    const ago = (ms: number) => relativeTime(new Date(now.getTime() - ms), now);
    const day = 86_400_000;
    expect(ago(30_000)).toBe('just now');
    expect(ago(-day)).toBe('just now');
    expect(ago(5 * 60_000)).toBe('5 minutes ago');
    expect(ago(3 * 3_600_000)).toBe('3 hours ago');
    expect(ago(day)).toBe('1 day ago');
    expect(ago(45 * day)).toBe('1 month ago');
    expect(ago(400 * day)).toBe('1 year ago');
  });

  test('historyTitle shows UTC dates with a three-letter September', () => {
    expect(
      historyTitle({
        createdAt: '2025-03-04T23:59:59Z',
        updatedAt: '2026-09-06T00:00:00Z',
      })
    ).toBe('Created 4 Mar 2025\nLast updated 6 Sep 2026');
    expect(historyTitle({ updatedAt: '2026-09-06T00:00:00Z' })).toBe(
      'Last updated 6 Sep 2026'
    );
  });
});

test.describe('OpenAPI JSON parser', () => {
  test('lists one endpoint per path and method with the API info', () => {
    const result = parseSwaggerJson(
      JSON.stringify({
        info: { title: 'Pets', version: '1.0.0' },
        paths: {
          '/pets': {
            get: { summary: 'List pets', tags: ['pets'] },
            post: { operationId: 'createPet' },
          },
          '/pets/{id}': { delete: {} },
        },
      })
    );
    expect(result.error).toBeNull();
    expect(result.info).toEqual({ title: 'Pets', version: '1.0.0' });
    expect(result.endpoints.map((e) => `${e.method} ${e.path}`)).toEqual([
      'GET /pets',
      'POST /pets',
      'DELETE /pets/{id}',
    ]);
    expect(result.endpoints[0]).toMatchObject({
      summary: 'List pets',
      description: '',
      tags: ['pets'],
      parameters: [],
    });
    expect(result.endpoints[1].operationId).toBe('createPet');
  });

  test('reports a document without paths', () => {
    const result = parseSwaggerJson('{"info":{"title":"x"}}');
    expect(result.endpoints).toEqual([]);
    expect(result.error).toBe('Invalid Swagger JSON: Missing paths object');
  });

  test('returns an error for invalid JSON instead of throwing', () => {
    const result = parseSwaggerJson('{not json');
    expect(result.endpoints).toEqual([]);
    expect(result.error).toBeTruthy();
  });
});

test('a lazy field shows its label and a loading line until the module loads', () => {
  const Field = lazyField(() => new Promise(() => {}));
  const html = renderToString(
    createElement(Field, { field: { label: 'Code' } } as never)
  );
  expect(html).toContain('Code');
  expect(html).toContain('Loading…');
});

test.describe('site colours', () => {
  const css = (scheme: Parameters<typeof siteColorsCss>[0]) => {
    const warnings: string[] = [];
    return { css: siteColorsCss(scheme, (m) => warnings.push(m)), warnings };
  };

  test('nothing valid set returns no CSS', () => {
    for (const scheme of [
      undefined,
      null,
      {},
      { siteColors: { primaryStart: null, primaryEnd: '' } },
      { customColorToggle: { disableColor: true, colorValue: '#112233' } },
    ]) {
      expect(css(scheme).css).toBeUndefined();
    }
  });

  test('values that are not hex colours never reach the CSS and are reported', () => {
    const bad = [
      'red',
      'rgb(0,0,0)',
      '#12',
      '#abcd',
      ' #fff',
      '#000;}body{display:none}',
      '</style><script>alert(1)</script>',
    ];
    for (const value of bad) {
      const { css: out, warnings } = css({
        siteColors: { primaryStart: value, secondaryStart: '#112233' },
      });
      expect(out).toContain('#112233');
      expect(out).not.toContain(value.trim());
      expect(warnings.join()).toContain('colorScheme.siteColors.primaryStart');
    }
  });

  test('the same bad value warns once across calls that share a warn', () => {
    const warnings: string[] = [];
    const warn = (message: string) => warnings.push(message);
    const scheme = { siteColors: { primaryStart: 'red' } };
    siteColorsCss(scheme, warn);
    siteColorsCss(scheme, warn);
    expect(warnings).toHaveLength(1);
  });

  test('a gradient end with no valid start is ignored with a warning', () => {
    const { warnings } = css({
      siteColors: { primaryStart: 'red', primaryEnd: '#112233' },
    });
    expect(warnings.join()).toContain('no valid primaryStart');
  });

  test('a gradient end without a start is ignored with a warning', () => {
    const { css: out, warnings } = css({
      siteColors: { primaryEnd: '#112233' },
    });
    expect(out).toBeUndefined();
    expect(warnings.join()).toContain('colorScheme.siteColors.primaryEnd');
  });

  test('a start-only colour is a solid gradient', () => {
    const { css: out } = css({ siteColors: { primaryStart: '#7C3AED' } });
    expect(out).toContain('--brand-primary-gradient-start:#7C3AED');
    expect(out).toContain('--brand-primary-gradient-end:#7C3AED');
  });
});

test.describe('site URL', () => {
  test('a missing or local site URL warns at build, a real one does not', () => {
    expect(siteUrlWarning(undefined)).toMatch(/No site URL is set/);
    expect(siteUrlWarning('http://localhost:4321')).toMatch(/localhost:4321/);
    expect(siteUrlWarning('http://127.0.0.1:8080')).toMatch(/SITE_URL/);
    expect(siteUrlWarning('https://docs.example.com')).toBeUndefined();
  });

  test('robots.txt points at the sitemap, or leaves the line out with no site', () => {
    expect(robotsTxt(new URL('https://docs.example.com'))).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://docs.example.com/sitemap-index.xml\n'
    );
    expect(robotsTxt(undefined)).toBe('User-agent: *\nAllow: /\n');
  });
});

test.describe('server runtime dependencies', () => {
  const server = 'dist/server';

  // A Node host may install with `pnpm install --prod`, so every package the
  // built server imports must be in `dependencies`, not `devDependencies`.
  test('every package the built server imports is a dependency', () => {
    test.skip(!existsSync(server), 'needs a build');
    const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
    const staticImport = /^import\s(?:[^;]*?\sfrom\s*)?["']([^"']+)["']/gm;
    const packages = new Set<string>();
    for (const file of readdirSync(server, { recursive: true }) as string[]) {
      if (!file.endsWith('.mjs')) continue;
      const code = readFileSync(join(server, file), 'utf8');
      for (const [, spec] of code.matchAll(staticImport)) {
        if (/^(\.|\/|node:|astro:|virtual:)/.test(spec)) continue;
        if (builtinModules.includes(spec)) continue;
        const parts = spec.split('/');
        packages.add(
          spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
        );
      }
    }
    expect(packages.size).toBeGreaterThan(0);
    const missing = [...packages].filter((name) => !dependencies[name]);
    expect(missing).toEqual([]);
  });
});
