export const locales = {
  en: {
    label: 'English',
    collection: 'docs',
    dir: 'content/docs',
    prefix: '/docs',
    nav: 'docs-navigation-bar.json',
    navDir: 'content/navigation-bar',
  },
  zh: {
    label: '中文',
    collection: 'docsZh',
    dir: 'content/docs-zh',
    prefix: '/docs/zh',
    nav: 'docs-navigation-bar-zh.json',
    navDir: 'content/navigation-bar-zh',
  },
} as const;

export type Locale = keyof typeof locales;
export const defaultLocale: Locale = 'en';
export const localeKeys = Object.keys(locales) as Locale[];
