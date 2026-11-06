import { requestWithMetadata } from '@tinacms/astro';
import client from '../../tina/__generated__/client';
import type {
  DocsQuery,
  DocsZhQuery,
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import { type Locale, locales } from './locales';
import type { NavData } from './nav';

export const getDoc = (locale: Locale, relativePath: string) => {
  const options = { relativePath };
  const primary = { priority: 'primary' } as const;
  return locales[locale].collection === 'docs'
    ? requestWithMetadata(client.queries.docs(options), primary)
    : requestWithMetadata(client.queries.docsZh(options), primary);
};

export const getNav = (locale: Locale) => {
  const options = { relativePath: locales[locale].nav };
  return locales[locale].collection === 'docs'
    ? requestWithMetadata(client.queries.navigationBar(options))
    : requestWithMetadata(client.queries.navigationBarZh(options));
};

export const getSettings = () =>
  client.queries.settings({ relativePath: 'config.json' });

type Page = {
  edges?:
    | ({ node?: { _sys: { relativePath: string } } | null } | null)[]
    | null;
  pageInfo: { hasNextPage: boolean; endCursor: string };
};

const fetchPage = async (
  locale: Locale,
  after: string | undefined
): Promise<Page | undefined> => {
  const args = { first: 100, after };
  if (locales[locale].collection === 'docs') {
    return (await client.queries.docsConnection(args)).data.docsConnection;
  }
  return (await client.queries.docsZhConnection(args)).data.docsZhConnection;
};

/** Every doc path for a locale, for `getStaticPaths`. */
export async function listDocPaths(locale: Locale): Promise<string[]> {
  const paths: string[] = [];
  let after: string | undefined;
  for (;;) {
    const page = await fetchPage(locale, after);
    for (const edge of page?.edges ?? []) {
      if (edge?.node) paths.push(edge.node._sys.relativePath);
    }
    if (!page?.pageInfo.hasNextPage) return paths;
    after = page.pageInfo.endCursor;
  }
}

export type Doc = DocsQuery['docs'] | DocsZhQuery['docsZh'];

export const docOf = (data: DocsQuery | DocsZhQuery): Doc =>
  'docs' in data ? data.docs : data.docsZh;

/** Unwraps a nav query result. A failed query returns `{}`, which gives `undefined`. */
export const navOf = (
  data: NavigationBarQuery | NavigationBarZhQuery | Record<string, never>
): NavData | undefined =>
  'navigationBar' in data
    ? data.navigationBar
    : 'navigationBarZh' in data
      ? data.navigationBarZh
      : undefined;
