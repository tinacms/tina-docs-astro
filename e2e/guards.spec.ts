import { expect, test } from '@playwright/test';
import { fileTreeRows } from '../src/lib/file-tree';
import { assertNavTargets } from '../src/lib/nav';
import { createNavigationCollection } from '../tina/collections/navigation-bar';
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
