import type {
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import type { Locale } from './locales';
import { docUrl, slugOf } from './routes';

export type NavNode =
  | { kind: 'group'; title: string; children: NavNode[] }
  | { kind: 'page'; title: string; url: string };

export type NavData =
  | NavigationBarQuery['navigationBar']
  | NavigationBarZhQuery['navigationBarZh'];

type RawItem = {
  title?: string | null;
  items?: RawItem[] | null;
  slug?: { title: string; _sys: { relativePath: string } } | null;
};

const toNodes = (
  items: RawItem[] | null | undefined,
  locale: Locale
): NavNode[] =>
  (items ?? []).flatMap((item): NavNode[] => {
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
        children: toNodes(item.items, locale),
      },
    ];
  });

export type NavTab = { title: string; tree: NavNode[] };

/** Every tab with its tree, in document order. */
export function navTabs(
  nav: NavData | null | undefined,
  locale: Locale
): NavTab[] {
  return (nav?.tabs ?? []).map((tab) => ({
    title: tab?.title || 'Docs',
    tree: toNodes(tab?.supermenuGroup as RawItem[], locale),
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
  current = ''
): NavNode[] {
  const tabs = navTabs(nav, locale);
  return tabs[activeTab(tabs, current)]?.tree ?? [];
}

export function navPages(tree: NavNode[]): { title: string; url: string }[] {
  return tree.flatMap((node) =>
    node.kind === 'page' ? [node] : navPages(node.children)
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
