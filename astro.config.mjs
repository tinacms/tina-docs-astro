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

const root = fileURLToPath(new URL('.', import.meta.url));
const redirects = readRedirects(root);
const { siteUrl } = JSON.parse(
  readFileSync(
    new URL('./content/settings/config.json', import.meta.url),
    'utf8'
  )
);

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

export default defineConfig({
  site: process.env.SITE_URL || siteUrl,
  output: 'static',
  devToolbar: { enabled: false },
  adapter: process.env.VERCEL ? vercel() : node({ mode: 'standalone' }),
  redirects: toAstroRedirects(redirects),
  integrations: [tina(), sitemap(), redirectRules()],
  vite: {
    plugins: [tailwindcss()],
    ssr: { noExternal: ['@tinacms/astro', '@tinacms/bridge'] },
    server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}'] } },
  },
});
