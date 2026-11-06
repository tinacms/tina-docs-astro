import type { IslandRegistry } from '@tinacms/astro/experimental';

import type {
  NavigationBarQuery,
  NavigationBarZhQuery,
} from '../../tina/__generated__/types';
import DocBody from '../components/DocBody.astro';
import Sidebar from '../components/layout/Sidebar.astro';
import { getDoc, getNav, navOf } from './data';
import { type Locale, defaultLocale } from './locales';
import { isSafeRelativePath, markdownUrlOf } from './routes';

const asLocale = (value: string | null): Locale =>
  value === 'zh' ? 'zh' : defaultLocale;

export const docWrapper = { tag: 'article', className: 'min-w-0' };
export const navWrapper = { tag: 'nav', className: 'sidebar' };

export const islands: IslandRegistry = {
  doc: {
    fetch: (_request, params) => {
      const path = params.get('path') ?? 'index.mdx';
      if (!isSafeRelativePath(path)) throw new Error('Invalid document path');
      return getDoc(asLocale(params.get('locale')), path);
    },
    component: DocBody,
    wrapper: docWrapper,
    propsFromData: (data, params) => ({
      doc: (data as { data?: { docs?: unknown; docsZh?: unknown } }).data,
      markdownUrl: markdownUrlOf(
        asLocale(params.get('locale')),
        params.get('path') ?? 'index.mdx'
      ),
    }),
  },
  nav: {
    fetch: (_request, params) => getNav(asLocale(params.get('locale'))),
    component: Sidebar,
    wrapper: navWrapper,
    propsFromData: (data, params) => ({
      nav: navOf(
        (data as { data: NavigationBarQuery | NavigationBarZhQuery }).data
      ),
      locale: asLocale(params.get('locale')),
      current: params.get('current') ?? '',
    }),
  },
};
