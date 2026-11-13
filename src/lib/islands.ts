import type { IslandRegistry } from '@tinacms/astro/experimental';

import type {
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import DocBody from '../components/DocBody.astro';
import Sidebar from '../components/layout/Sidebar.astro';
import type { ApiSchema } from './api-schema';
import { getApiSchemasFresh, getDoc, getNav, navOf } from './data';
import { type Locale, defaultLocale } from './locales';
import { isSafeRelativePath, markdownUrlOf } from './routes';

const asLocale = (value: string | null): Locale =>
  value === 'zh' ? 'zh' : defaultLocale;

export const docWrapper = { tag: 'article', className: 'min-w-0' };
export const navWrapper = { tag: 'nav', className: 'sidebar' };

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
    fetch: async (_request, params) => {
      const [nav, schemas] = await Promise.all([
        getNav(asLocale(params.get('locale'))),
        getApiSchemasFresh(),
      ]);
      return { ...nav, schemas };
    },
    component: Sidebar,
    wrapper: navWrapper,
    propsFromData: (data, params) => ({
      nav: navOf(
        (data as { data: NavigationBarQuery | NavigationBarZhQuery }).data
      ),
      schemas: (data as { schemas: ApiSchema[] }).schemas,
      locale: asLocale(params.get('locale')),
      current: params.get('current') ?? '',
    }),
  },
};
