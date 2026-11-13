import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Locale, localeKeys, locales } from './locales';
import { docUrl, isSafeSlug, slugOf } from './routes';

export type Redirect = {
  source: string;
  destination: string;
  status: 301 | 302;
};

export const isLocalPath = (value: string) =>
  /^\/(?!\/)[^\s\\]*$/.test(value) &&
  !/%(2e|2f|5c)/i.test(value) &&
  value.split('/').every((part) => part !== '.' && part !== '..');

const walk = (dir: string, base = ''): string[] =>
  readdirSync(join(dir, base), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(dir, join(base, entry.name))
      : /\.mdx?$/.test(entry.name)
        ? [join(base, entry.name)]
        : []
  );

const aliasOf = (source: string) => {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';
  const value = /^alias:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(frontmatter)?.[1];
  return value && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) ? value : undefined;
};

/** Alias and settings redirects, read from content files when the config loads. */
export function readRedirects(root: string): Redirect[] {
  const redirects: Redirect[] = [];

  const settings = JSON.parse(
    readFileSync(join(root, 'content/settings/config.json'), 'utf8')
  ) as {
    redirects?: {
      source?: string;
      destination?: string;
      permanent?: boolean;
    }[];
  };
  for (const [index, entry] of (settings.redirects ?? []).entries()) {
    if (
      !entry.source ||
      !entry.destination ||
      !isLocalPath(entry.source) ||
      !isLocalPath(entry.destination)
    ) {
      throw new Error(
        `Invalid redirect at settings.redirects[${index}]: source and destination must be local paths starting with a single /`
      );
    }
    redirects.push({
      source: entry.source,
      destination: entry.destination,
      status: entry.permanent ? 301 : 302,
    });
  }

  for (const key of localeKeys as Locale[]) {
    const { dir, prefix } = locales[key];
    for (const file of walk(join(root, dir))) {
      const alias = aliasOf(readFileSync(join(root, dir, file), 'utf8'));
      const slug = slugOf(file.split('\\').join('/'));
      if (alias && isSafeSlug(slug)) {
        redirects.push({
          source: `${prefix}/r/${alias}`,
          destination: docUrl(key, slug),
          status: 302,
        });
      }
    }
  }
  const sources = new Set<string>();
  for (const { source } of redirects) {
    if (sources.has(source)) throw new Error(`Duplicate redirect: ${source}`);
    sources.add(source);
  }
  return redirects;
}

export const toAstroRedirects = (redirects: Redirect[]) =>
  Object.fromEntries(
    redirects.map(({ source, destination, status }) => [
      source,
      { status, destination },
    ])
  );

export const toRedirectsFile = (redirects: Redirect[]) =>
  `${redirects.map((r) => `${r.source} ${r.destination} ${r.status}`).join('\n')}\n`;

const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const toRedirectPage = (destination: string) => {
  const target = escapeAttribute(destination);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Redirecting</title><link rel="canonical" href="${target}"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${target}"></head><body><a href="${target}">Redirecting</a></body></html>\n`;
};
