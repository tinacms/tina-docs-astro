import { requestWithMetadata } from '@tinacms/astro';
import client from '../../tina/__generated__/client';
import type {
  DocsQuery,
  DocsZhQuery,
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import { type ApiSchema, ApiSchemaError, parse } from './api-schema';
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

/** Site-wide meta tags from Settings, written into every page's `<head>`. */
export type SiteMeta = {
  publisher?: string;
  applicationName?: string;
  keywords?: string;
};

export const siteMetaOf = (settings: {
  publisher?: string | null;
  applicationName?: string | null;
  keywords?: string | null;
}): SiteMeta => ({
  publisher: settings.publisher?.trim() || undefined,
  applicationName: settings.applicationName?.trim() || undefined,
  keywords: settings.keywords?.trim() || undefined,
});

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

/**
 * Reads and parses every API Schema document. Strict (the build) fails on the
 * first that does not parse; lenient (islands) keeps a placeholder carrying the
 * parse error, so the preview shows it inline.
 */
async function readApiSchemas(lenient: boolean): Promise<ApiSchema[]> {
  const schemas: ApiSchema[] = [];
  let after: string | undefined;
  for (;;) {
    const { data } = await client.queries.apiSchemaConnection({
      first: 100,
      after,
    });
    const connection = data.apiSchemaConnection;
    for (const edge of connection.edges ?? []) {
      const node = edge?.node;
      if (!node) continue;
      const path = node._sys.relativePath;
      try {
        schemas.push(parse(path, node.apiSchema ?? ''));
      } catch (error) {
        if (!lenient || !(error instanceof ApiSchemaError)) throw error;
        schemas.push({ path, endpoints: [], error: error.message });
      }
    }
    if (!connection.pageInfo.hasNextPage) return schemas;
    after = connection.pageInfo.endCursor;
  }
}

let cachedSchemas: Promise<ApiSchema[]> | undefined;

/**
 * Parsed API schemas for page rendering. Cached only in the static build
 * (`import.meta.env.PROD`); under `astro dev` it reads fresh every time.
 * Never use this from an island route: that runs on demand in production too.
 */
export const getApiSchemas = (): Promise<ApiSchema[]> => {
  if (!import.meta.env.PROD) return readApiSchemas(false);
  cachedSchemas ??= readApiSchemas(false);
  return cachedSchemas;
};

/** Always reads fresh. The island route's `fetch` uses only this, so previews are never stale. */
export const getApiSchemasFresh = () => readApiSchemas(true);
