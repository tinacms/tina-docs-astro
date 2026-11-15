const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/**
 * The build warning for a site URL that can't be the public origin: none set
 * (blank `siteUrl`, no `SITE_URL`) or a local one such as the shipped
 * `http://localhost:4321`. Undefined when the site looks real.
 */
export const siteUrlWarning = (site: string | undefined) => {
  const fix =
    'Set SITE_URL (or `siteUrl` in content/settings/config.json) to the public origin, e.g. https://docs.example.com.';
  if (!site)
    return `No site URL is set: canonical, hreflang and og:image URLs are relative, and the sitemap and robots.txt Sitemap line are skipped. ${fix}`;
  // An unparseable value fails Astro's own config check, so it isn't reported here.
  if (URL.canParse(site) && LOCAL_HOSTS.has(new URL(site).hostname))
    return `The site URL is ${site}: canonical, hreflang, og:image, sitemap and robots.txt URLs will point at it. ${fix}`;
  return undefined;
};

/** robots.txt body. Without a site there is no sitemap to point at. */
export const robotsTxt = (site: URL | undefined) =>
  `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${new URL('sitemap-index.xml', site).href}\n` : ''}`;
