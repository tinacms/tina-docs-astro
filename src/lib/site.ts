import { type EndpointPage, planApiPages } from './api-pages';
import { getApiSchemas, getNav, listDocPaths, navOf } from './data';
import { type Locale, localeKeys, locales } from './locales';
import { apiGroupsOf } from './nav';
import { assertDocPaths, docUrl, slugOf } from './routes';

let cached: Promise<Record<Locale, string[]>> | undefined;

/**
 * Doc relative paths per locale. Listed once per build; in dev, on every call,
 * so created, renamed and moved docs show up without a restart.
 * Throws (failing the build) for a file name no page URL can be made from.
 */
export const docPathsByLocale = () => {
  if (cached && import.meta.env.PROD) return cached;
  cached = Promise.all(
    localeKeys.map(async (key) => {
      const paths = await listDocPaths(key);
      assertDocPaths(locales[key].dir, paths);
      return paths;
    })
  ).then(
    (lists) =>
      Object.fromEntries(localeKeys.map((key, i) => [key, lists[i]])) as Record<
        Locale,
        string[]
      >
  );
  return cached;
};

/** Docs page URLs only: what an endpoint page URL must not collide with. */
export async function docUrls() {
  const byLocale = await docPathsByLocale();
  return new Set(
    localeKeys.flatMap((key) =>
      byLocale[key].map((path) => docUrl(key, slugOf(path)))
    )
  );
}

/** Every page URL: docs pages plus the generated endpoint pages. */
export async function knownUrls() {
  const urls = await docUrls();
  for (const { url } of await apiPages()) urls.add(url);
  return urls;
}

let cachedPages: Promise<EndpointPage[]> | undefined;

/**
 * Endpoint pages to generate, for every locale whose navigation has API groups.
 * Throws (failing the build) for a group that does not resolve.
 */
export const apiPages = () => {
  if (cachedPages && import.meta.env.PROD) return cachedPages;
  cachedPages = (async () => {
    const [schemas, docs] = await Promise.all([getApiSchemas(), docUrls()]);
    const pages: EndpointPage[] = [];
    for (const key of localeKeys) {
      const nav = navOf((await getNav(key)).data);
      const where = `${locales[key].navDir}/${locales[key].nav}`;
      pages.push(
        ...planApiPages(key, apiGroupsOf(nav, where), schemas, docs, where)
      );
    }
    return pages;
  })();
  return cachedPages;
};
