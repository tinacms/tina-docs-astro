import type { APIRoute } from 'astro';
import { robotsTxt } from '../lib/site-url';

// Allows all crawlers and points them at the sitemap index. The origin comes
// from Astro's `site` (SITE_URL, else `siteUrl` in settings), the same value
// @astrojs/sitemap uses, so the two cannot disagree. With no site, the sitemap
// is skipped, so the Sitemap line is left out.
export const GET: APIRoute = ({ site }) =>
  new Response(robotsTxt(site), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
