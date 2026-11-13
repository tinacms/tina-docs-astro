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

const root = fileURLToPath(new URL('.', import.meta.url));
// Test-only: E2E_CONTENT_ROOT points at a folder holding a `content/` tree.
// Unset or empty means the repo root, which is every real build.
const contentRoot = resolve(root, process.env.E2E_CONTENT_ROOT || '.');
const redirects = readRedirects(contentRoot);
const { siteUrl } = JSON.parse(
  readFileSync(resolve(contentRoot, 'content/settings/config.json'), 'utf8')
);

const onVercel = Boolean(process.env.VERCEL);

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
  // Blank means "no site": Astro rejects an empty string, and pages then emit
  // bare-path canonical and OG image URLs.
  site: process.env.SITE_URL || siteUrl || undefined,
  output: 'static',
  devToolbar: { enabled: false },
  adapter: onVercel ? vercel() : node({ mode: 'standalone' }),
  redirects: toAstroRedirects(redirects),
  integrations: [
    tina(),
    // Locale 404 pages (`/docs/zh/404`) are not content.
    sitemap({ filter: (page) => !/\/404\/?$/.test(new URL(page).pathname) }),
    redirectRules(),
    ...(onVercel ? [markdownNegotiation(), localeNotFound()] : []),
  ],
  vite: {
    plugins: [tailwindcss()],
    ssr: { noExternal: ['@tinacms/astro', '@tinacms/bridge'] },
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}'] } },
  },
});
