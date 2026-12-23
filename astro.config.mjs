import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import node from '@astrojs/node';
import sitemap from '@astrojs/sitemap';
import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';
import tina from '@tinacms/astro/integration';
import { defineConfig } from 'astro/config';
import {
  readRedirects,
  toAstroRedirects,
  toRedirectPage,
  toRedirectsFile,
} from './src/lib/redirects.ts';
import { addNegotiationRoutesToFile } from './src/lib/negotiation.ts';
import { addNotFoundRoutesToFile } from './src/lib/not-found.ts';
import { siteUrlWarning } from './src/lib/site-url.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
// Test-only: E2E_CONTENT_ROOT points at a folder holding a `content/` tree.
// Unset or empty means the repo root, which is every real build.
const contentRoot = resolve(root, process.env.E2E_CONTENT_ROOT || '.');
const redirects = readRedirects(contentRoot);
const { siteUrl } = JSON.parse(
  readFileSync(resolve(contentRoot, 'content/settings/config.json'), 'utf8')
);

const onVercel = Boolean(process.env.VERCEL);
// Blank means "no site": Astro rejects an empty string, and pages then emit
// bare-path canonical, hreflang and OG image URLs.
const site = process.env.SITE_URL || siteUrl || undefined;

// Warns (never fails) on a build whose site URL is missing or local, so a
// deploy without SITE_URL doesn't silently ship localhost URLs.
const siteUrlCheck = () => ({
  name: 'site-url-check',
  hooks: {
    'astro:config:setup': ({ command, logger }) => {
      const warning = command === 'build' && siteUrlWarning(site);
      if (warning) logger.warn(warning);
    },
  },
});

const redirectRules = () => ({
  name: 'redirect-rules',
  hooks: {
    'astro:build:done': ({ dir }) => {
      writeFileSync(new URL('_redirects', dir), toRedirectsFile(redirects));
      const outDir = resolve(fileURLToPath(dir));
      for (const redirect of redirects) {
        const file = resolve(outDir, `.${redirect.source}`, 'index.html');
        if (!file.startsWith(outDir + sep) || existsSync(file)) continue;
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, toRedirectPage(redirect.destination));
      }
    },
  },
});

// Vercel only: adds Accept: text/markdown routes to the adapter's config.json
// (written to <root>/.vercel/output). Registered after the adapter, so its
// astro:build:done hook runs once the adapter has written that file.
const markdownNegotiation = () => ({
  name: 'markdown-negotiation',
  hooks: {
    'astro:build:done': () =>
      addNegotiationRoutesToFile(resolve(root, '.vercel/output/config.json')),
  },
});

// Vercel only: serves each non-default locale's 404 page for missing URLs
// under its prefix (src/lib/not-found.ts). Other hosts serve /404.html.
const localeNotFound = () => ({
  name: 'locale-not-found',
  hooks: {
    'astro:build:done': () =>
      addNotFoundRoutesToFile(resolve(root, '.vercel/output/config.json')),
  },
});

export default defineConfig({
  site,
  output: 'static',
  devToolbar: { enabled: false },
  adapter: onVercel ? vercel() : node({ mode: 'standalone' }),
  redirects: toAstroRedirects(redirects),
  integrations: [
    siteUrlCheck(),
    tina(),
    // Pages build to `<path>/index.html`, which the sitemap lists as `<path>/`;
    // canonical, hreflang and nav links use `<path>`, so list that form.
    // Locale 404 pages (`/docs/zh/404`) and the 500 page are not content.
    sitemap({
      filter: (page) => !/\/(404|500)\/?$/.test(new URL(page).pathname),
      serialize: (item) => ({ ...item, url: item.url.replace(/(.)\/$/, '$1') }),
    }),
    redirectRules(),
    ...(onVercel ? [markdownNegotiation(), localeNotFound()] : []),
  ],
  vite: {
    plugins: [tailwindcss()],
    ssr: { noExternal: ['@tinacms/astro', '@tinacms/bridge'] },
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}'] } },
  },
});
