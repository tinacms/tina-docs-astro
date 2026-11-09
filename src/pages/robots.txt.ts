import type { APIRoute } from 'astro';

// Allows all crawlers and points them at the sitemap index. The origin comes
// from Astro's `site` (SITE_URL, else `siteUrl` in settings), the same value
// @astrojs/sitemap uses, so the two cannot disagree.
export const GET: APIRoute = ({ site }) => {
  if (!site)
    throw new Error('robots.txt needs `site` to be set in astro config');
  const sitemap = new URL('sitemap-index.xml', site);
  return new Response(`User-agent: *\nAllow: /\n\nSitemap: ${sitemap.href}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
