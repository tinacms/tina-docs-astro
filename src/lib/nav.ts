import type {
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import {
  type ApiGroup,
  endpointUrl,
  parseApiGroup,
  resolveGroup,
} from './api-pages';
import { type ApiSchema, endpointTitle } from './api-schema';
import type { Locale } from './locales';
import { docUrl, slugOf } from './routes';

export type NavNode =
  | { kind: 'group'; title: string; children: NavNode[] }
  | { kind: 'page'; title: string; url: string; method?: string };

export type NavData =
  | NavigationBarQuery['navigationBar']
  | NavigationBarZhQuery['navigationBarZh'];

type RawItem = {
  title?: string | null;
  items?: RawItem[] | null;
  slug?: { title: string; _sys: { relativePath: string } } | null;
  apiGroup?: string | null;
};

const titleCase = (text: string) =>
  text.replace(
    /(^|\s)(\S)/g,
    (_, space: string, char: string) => space + char.toUpperCase()
  );

/**
 * A group of API references as a nav group of endpoint pages. A group that does
 * not resolve (no schema or tag, a removed schema or endpoint) is skipped here;
 * the page guards are what fail the build for it.
 */
function apiGroupNode(
  text: string,
  locale: Locale,
  schemas: ApiSchema[]
): NavNode[] {
  try {
    const group = parseApiGroup(text);
    if (!group) return [];
    const { endpoints } = resolveGroup(group, schemas, '');
    return [
      {
        kind: 'group',
        title: titleCase(group.tag),
        children: endpoints.map((e) => ({
          kind: 'page',
          title: endpointTitle(e),
          url: endpointUrl(locale, group.tag, e),
          method: e.method,
        })),
      },
    ];
  } catch {
    return [];
  }
}

const toNodes = (
  items: RawItem[] | null | undefined,
  locale: Locale,
  schemas: ApiSchema[]
): NavNode[] =>
  (items ?? []).flatMap((item): NavNode[] => {
    if (item.apiGroup) return apiGroupNode(item.apiGroup, locale, schemas);
    if (item.slug) {
      return [
        {
          kind: 'page',
          title: item.slug.title,
          url: docUrl(locale, slugOf(item.slug._sys.relativePath)),
        },
      ];
    }
    return [
      {
        kind: 'group',
        title: item.title ?? '',
        children: toNodes(item.items, locale, schemas),
      },
    ];
  });

export type NavTab = { title: string; tree: NavNode[] };

/** Every tab with its tree, in document order. */
export function navTabs(
  nav: NavData | null | undefined,
  locale: Locale,
  schemas: ApiSchema[] = []
): NavTab[] {
  return (nav?.tabs ?? []).map((tab) => ({
    title: tab?.title || 'Docs',
    tree: toNodes(tab?.supermenuGroup as RawItem[], locale, schemas),
  }));
}

const holds = (nodes: NavNode[], url: string): boolean =>
  nodes.some((node) =>
    node.kind === 'page' ? node.url === url : holds(node.children, url)
  );

/** The tab whose tree holds the page, or the first tab. */
export function activeTab(tabs: NavTab[], current: string): number {
  const index = tabs.findIndex((tab) => holds(tab.tree, current));
  return index === -1 ? 0 : index;
}

/** The tree of the tab that holds the current page. */
export function navTree(
  nav: NavData | null | undefined,
  locale: Locale,
  current = '',
  schemas: ApiSchema[] = []
): NavNode[] {
  const tabs = navTabs(nav, locale, schemas);
  return tabs[activeTab(tabs, current)]?.tree ?? [];
}

export function navPages(tree: NavNode[]): { title: string; url: string }[] {
  return tree.flatMap((node) =>
    node.kind === 'page' ? [node] : navPages(node.children)
  );
}

/** Every non-empty API group in the navigation. Throws on an `apiGroup` that is not JSON. */
export function apiGroupsOf(
  nav: NavData | null | undefined,
  where: string
): ApiGroup[] {
  return (nav?.tabs ?? []).flatMap((tab) =>
    ((tab?.supermenuGroup ?? []) as RawItem[]).flatMap((item) => {
      if (!item.apiGroup) return [];
      try {
        const group = parseApiGroup(item.apiGroup);
        return group ? [group] : [];
      } catch (error) {
        throw new Error(
          `${where}: apiGroup is not valid JSON (${String(error)})`
        );
      }
    })
  );
}

/** Build-time check: every nav entry must point at an existing page. */
export function assertNavTargets(tree: NavNode[], knownUrls: Set<string>) {
  for (const page of navPages(tree)) {
    if (!knownUrls.has(page.url)) {
      throw new Error(`Navigation points to a missing page: ${page.url}`);
    }
  }
}

/** Group titles leading to a page, then the page title. */
export function trailOf(
  tree: NavNode[],
  url: string,
  trail: string[] = []
): string[] | undefined {
  for (const node of tree) {
    if (node.kind === 'page') {
      if (node.url === url) return [...trail, node.title];
    } else {
      const found = trailOf(node.children, url, [...trail, node.title]);
      if (found) return found;
    }
  }
  return undefined;
}
