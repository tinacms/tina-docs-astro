import type { IslandRegistry } from '@tinacms/astro/experimental';

import type {
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import DocBody from '../components/DocBody.astro';
import Header from '../components/layout/Header.astro';
import Sidebar from '../components/layout/Sidebar.astro';
import type { ApiSchema } from './api-schema';
import { getApiSchemasFresh, getDoc, getNav, navOf } from './data';
import { type Locale, defaultLocale, localeKeys, locales } from './locales';
import { isSafeRelativePath, markdownUrlOf } from './routes';

const asLocale = (value: string | null): Locale =>
  value === 'zh' ? 'zh' : defaultLocale;

export const docWrapper = { tag: 'article', className: 'min-w-0' };
export const navWrapper = { tag: 'nav', className: 'sidebar' };
// `contents` keeps the header and the mobile menu laid out as if unwrapped.
export const headerWrapper = { tag: 'div', className: 'contents' };

/** Encodes a page's other-locale links for the header island's params. */
export const encodeAlternates = (alternates: Partial<Record<Locale, string>>) =>
  JSON.stringify(alternates);

/**
 * Reads the header island's `alternates` param back. Anyone can post to the
 * island route, so only known locales with a link under their own prefix pass.
 */
export const decodeAlternates = (
  value: string | null
): Partial<Record<Locale, string>> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value ?? '{}');
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};
  const entries = Object.entries(parsed as Record<string, unknown>);
  return Object.fromEntries(
    entries.filter(
      ([key, href]) =>
        (localeKeys as string[]).includes(key) &&
        typeof href === 'string' &&
        href.startsWith(locales[key as Locale].prefix) &&
        !href.startsWith('//')
    )
  );
};

const navWithSchemas = async (locale: Locale) => {
  const [nav, schemas] = await Promise.all([
    getNav(locale),
    getApiSchemasFresh(),
  ]);
  return { ...nav, schemas };
};

type NavResult = {
  data: NavigationBarQuery | NavigationBarZhQuery;
  schemas: ApiSchema[];
};

export const islands: IslandRegistry = {
  doc: {
    // The island route runs on demand in production too, so it only ever reads schemas fresh.
    fetch: async (_request, params) => {
      const path = params.get('path') ?? 'index.mdx';
      if (!isSafeRelativePath(path)) throw new Error('Invalid document path');
      const [doc, schemas] = await Promise.all([
        getDoc(asLocale(params.get('locale')), path),
        getApiSchemasFresh(),
      ]);
      return { ...doc, schemas };
    },
    component: DocBody,
    wrapper: docWrapper,
    propsFromData: (data, params) => ({
      doc: (data as { data?: { docs?: unknown; docsZh?: unknown } }).data,
      schemas: (data as { schemas: ApiSchema[] }).schemas,
      preview: true,
      locale: asLocale(params.get('locale')),
      markdownUrl: markdownUrlOf(
        asLocale(params.get('locale')),
        params.get('path') ?? 'index.mdx'
      ),
    }),
  },
  nav: {
    fetch: (_request, params) => navWithSchemas(asLocale(params.get('locale'))),
    component: Sidebar,
    wrapper: navWrapper,
    propsFromData: (data, params) => ({
      nav: navOf((data as NavResult).data),
      schemas: (data as NavResult).schemas,
      locale: asLocale(params.get('locale')),
      current: params.get('current') ?? '',
    }),
  },
  // The header reads the same navigation document: tabs, CTA buttons and logos.
  header: {
    fetch: (_request, params) => navWithSchemas(asLocale(params.get('locale'))),
    component: Header,
    wrapper: headerWrapper,
    propsFromData: (data, params) => ({
      nav: navOf((data as NavResult).data),
      schemas: (data as NavResult).schemas,
      locale: asLocale(params.get('locale')),
      current: params.get('current') ?? '',
      siteTitle: params.get('siteTitle') ?? '',
      alternates: decodeAlternates(params.get('alternates')),
    }),
  },
};
