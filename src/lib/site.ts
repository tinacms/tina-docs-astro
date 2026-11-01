import { listDocPaths } from './data';
import { type Locale, localeKeys } from './locales';
import { docUrl, slugOf } from './routes';

let cached: Promise<Record<Locale, string[]>> | undefined;

/** Doc relative paths per locale, listed once per build. */
export const docPathsByLocale = () => {
  cached ??= Promise.all(localeKeys.map((key) => listDocPaths(key))).then(
    (lists) =>
      Object.fromEntries(localeKeys.map((key, i) => [key, lists[i]])) as Record<
        Locale,
        string[]
      >
  );
  return cached;
};

export async function knownUrls() {
  const byLocale = await docPathsByLocale();
  return new Set(
    localeKeys.flatMap((key) =>
      byLocale[key].map((path) => docUrl(key, slugOf(path)))
    )
  );
}
