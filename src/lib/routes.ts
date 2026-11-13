import { type Locale, defaultLocale, locales } from './locales';

/** `a/b.mdx` -> `a/b`; `index.mdx` -> ``; `a/index.mdx` -> `a`. */
export const slugOf = (relativePath: string) =>
  relativePath.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');

export const docUrl = (locale: Locale, slug: string) =>
  slug ? `${locales[locale].prefix}/${slug}` : locales[locale].prefix;

/**
 * The page URL plus `.md`: `/docs.md`, `/docs/a/b.md`. The locale index is also
 * served at `<prefix>/index.md`.
 */
export const markdownUrlOf = (locale: Locale, relativePath: string) =>
  `${docUrl(locale, slugOf(relativePath))}.md`;

/** Accepts only plain slug segments; blocks traversal and odd characters. */
export const isSafeSlug = (slug: string) =>
  slug === '' ||
  slug.split('/').every((part) => /^[\p{L}\p{N}_-]+$/u.test(part));

export const isSafeRelativePath = (relativePath: string) =>
  /\.mdx$/.test(relativePath) && isSafeSlug(relativePath.slice(0, -4));

export const localeOfPath = (pathname: string): Locale => {
  for (const key of Object.keys(locales) as Locale[]) {
    if (key === defaultLocale) continue;
    const prefix = locales[key].prefix;
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) return key;
  }
  return defaultLocale;
};

/** The `[...slug]` route param for a page URL: `/docs/zh/a/b` -> `a/b`. */
export const slugOfUrl = (locale: Locale, url: string) =>
  url.slice(locales[locale].prefix.length + 1);
