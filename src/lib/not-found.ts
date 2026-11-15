import { readFileSync, writeFileSync } from 'node:fs';
import { defaultLocale, locales } from './locales';
import type { VercelRoute } from './negotiation';

/**
 * Per-locale 404 pages on Vercel. Astro serves one `/404.html` for every
 * missing URL, so the build adds a route per non-default locale that serves
 * `<prefix>/404/index.html` (built from `src/pages/docs/<locale>/404.astro`) for
 * missing URLs under that prefix. The routes go right before the adapter's
 * catch-all 404, so they only apply when no file or function matched.
 * Other hosts serve `/404.html` for every locale.
 */

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const notFoundRoutes = (
  localeMap: Record<string, { prefix: string }> = locales,
  fallback: string = defaultLocale
): VercelRoute[] =>
  Object.entries(localeMap)
    .filter(([key]) => key !== fallback)
    // Longest prefix first, so a nested locale prefix wins over its parent.
    .sort(([, a], [, b]) => b.prefix.length - a.prefix.length)
    .map(([, { prefix }]) => ({
      src: `^${escapeRegExp(prefix)}(?:/.*)?$`,
      dest: `${prefix}/404/index.html`,
      status: 404,
    }));

const isCatchAll404 = (route: VercelRoute) =>
  route.dest === '/404.html' && route.status === 404;

/**
 * Inserts `routes` right before the adapter's catch-all `/404.html` route.
 * Idempotent. Throws if the config can't be parsed or has no such route (the
 * adapter's output shape changed).
 */
export const addNotFoundRoutes = (
  configText: string,
  routes: VercelRoute[] = notFoundRoutes()
): string => {
  let config: { routes?: VercelRoute[] };
  try {
    config = JSON.parse(configText);
  } catch {
    throw new Error('Vercel config.json is not valid JSON');
  }
  const existing = Array.isArray(config.routes) ? config.routes : [];
  const mine = new Set(routes.map((r) => JSON.stringify(r)));
  const kept = existing.filter((r) => !mine.has(JSON.stringify(r)));
  const at = kept.findIndex(isCatchAll404);
  if (at === -1) {
    throw new Error(
      'Vercel config.json has no catch-all /404.html route; the @astrojs/vercel output shape changed'
    );
  }
  kept.splice(at, 0, ...routes);
  return `${JSON.stringify({ ...config, routes: kept }, null, 2)}\n`;
};

/** Reads, transforms and writes back; the file is untouched on any error. */
export const addNotFoundRoutesToFile = (path: URL | string) => {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`Vercel config.json not found at ${String(path)}`);
  }
  writeFileSync(path, addNotFoundRoutes(text));
};
