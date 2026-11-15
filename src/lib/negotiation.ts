import { readFileSync, writeFileSync } from 'node:fs';
import { locales } from './locales';

/**
 * Accept-header content negotiation for Vercel. Pages are prerendered, so
 * there is no request-time code; instead the build adds header-conditional
 * routes to `.vercel/output/config.json` that rewrite a docs URL to its `.md`
 * twin. Other hosts keep the `.md` URLs only.
 */

const DOCS = '/docs';

/**
 * Matches an Accept header that prefers `text/markdown`: it contains it, does
 * not give it `q=0`, and does not list `text/html` before it. Starts with `^`
 * and ends with `.*` so it answers the same whether Vercel matches it as-is or
 * wrapped as `^(?:...)$`. Lowercase only (agents send lowercase).
 *
 * Differs from `Negotiator` (used by `tina-docs`) when q-values reorder the two
 * types (`text/markdown;q=0.9, text/html` gives Markdown here), and for
 * `text/markdown; charset=utf-8`, which gets Markdown here.
 */
export const markdownAcceptPattern =
  '^(?!.*text/html.*text/markdown)(?!.*text/markdown\\s*;\\s*q=0(?:\\.0*)?\\s*(?:,|$)).*text/markdown.*';

export type VercelRoute = {
  src?: string;
  dest?: string;
  headers?: Record<string, string>;
  continue?: boolean;
  check?: boolean;
  handle?: string;
  has?: { type: 'header'; key: string; value: string }[];
  status?: number;
};

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Routes to insert before the `filesystem` handle. Locale index routes come
 * before the page route so `/docs/zh` maps to `/docs/zh.md`: the page URL plus
 * `.md`, like every other page (`/docs/zh/index.md` serves the same body).
 */
export const negotiationRoutes = (
  localeMap: Record<string, { prefix: string }> = locales
): VercelRoute[] => {
  const has = [
    { type: 'header' as const, key: 'accept', value: markdownAcceptPattern },
  ];
  const indexes = Object.values(localeMap).map(({ prefix }) => ({
    src: `^${escapeRegExp(prefix)}/?$`,
    dest: `${prefix}.md`,
    has,
    check: true,
  }));
  return [
    {
      src: `^${escapeRegExp(DOCS)}(?:/.*)?$`,
      headers: { Vary: 'Accept' },
      continue: true,
    },
    ...indexes,
    {
      // Segments with a dot are files (`.md`, images): never rewritten.
      src: `^${escapeRegExp(DOCS)}/([^/.]+(?:/[^/.]+)*)/?$`,
      dest: `${DOCS}/$1.md`,
      has,
      check: true,
    },
  ];
};

/**
 * Inserts `routes` right before `{ handle: 'filesystem' }`. Idempotent: equal
 * routes already present are dropped first. Throws if the config can't be
 * parsed or has no filesystem handle (the adapter's output shape changed).
 */
export const addNegotiationRoutes = (
  configText: string,
  routes: VercelRoute[] = negotiationRoutes()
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
  const at = kept.findIndex((r) => r.handle === 'filesystem');
  if (at === -1) {
    throw new Error(
      "Vercel config.json has no { handle: 'filesystem' } route; the @astrojs/vercel output shape changed"
    );
  }
  kept.splice(at, 0, ...routes);
  return `${JSON.stringify({ ...config, routes: kept }, null, 2)}\n`;
};

/** Reads, transforms and writes back; the file is untouched on any error. */
export const addNegotiationRoutesToFile = (path: URL | string) => {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`Vercel config.json not found at ${String(path)}`);
  }
  writeFileSync(path, addNegotiationRoutes(text));
};
