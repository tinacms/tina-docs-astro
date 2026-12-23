import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';

test('mermaid code blocks render as diagrams in light and dark', async ({
  page,
}) => {
  await page.goto('/docs/guides/diagrams');
  const diagrams = page.locator('[data-mermaid]');
  await expect(diagrams.first()).toBeVisible();
  const total = await diagrams.count();
  await expect(page.locator('[data-mermaid-output] svg')).toHaveCount(total);
  await expect(page.locator('[data-mermaid-source]:visible')).toHaveCount(0);
  const nodeFill = () =>
    page
      .locator('[data-mermaid-output] svg .node rect')
      .first()
      .evaluate((rect) => getComputedStyle(rect).fill);
  await expect.poll(nodeFill).toBe('rgb(236, 236, 255)');
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect.poll(nodeFill).toBe('rgb(31, 32, 32)');
  await expect(page.locator('[data-mermaid-output] svg')).toHaveCount(total);
});

test('diagrams have an accessible name and description', async ({ page }) => {
  await page.goto('/docs/guides/diagrams');
  const graphic = page.locator('[data-mermaid-output] svg').first();
  await expect(graphic).toHaveAccessibleName('Diagram');
  await expect(graphic).toHaveAccessibleDescription(/flowchart TD/);
  const results = await new AxeBuilder({ page })
    .include('[data-mermaid]')
    .analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical'
  );
  expect(serious.map((v) => v.id)).toEqual([]);
});

test('identical diagrams keep unique ids after a theme change', async ({
  page,
}) => {
  await page.goto('/docs/guides/diagrams');
  const graphics = page.locator('[data-mermaid-output] svg');
  const total = await page.locator('[data-mermaid]').count();
  await expect(graphics).toHaveCount(total);
  const root = page.locator('html');
  // Light to dark and back restores the light diagrams from the cache.
  const nodeFill = () =>
    graphics
      .last()
      .locator('.node rect')
      .first()
      .evaluate((rect) => getComputedStyle(rect).fill);
  await root.evaluate((el) => el.classList.add('dark'));
  await expect.poll(nodeFill).toBe('rgb(31, 32, 32)');
  await root.evaluate((el) => el.classList.remove('dark'));
  await expect.poll(nodeFill).toBe('rgb(236, 236, 255)');
  await expect(graphics).toHaveCount(total);
  const ids = await page
    .locator('[data-mermaid] [id]')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(new Set(ids).size).toBe(ids.length);
});

test('a diagram shows a placeholder until Mermaid loads', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/mermaid\.core\./, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/docs/guides/diagrams');
  const diagram = page.locator('[data-mermaid]').first();
  await expect(diagram).toHaveAttribute('data-mermaid-state', 'loading');
  await expect(diagram.locator('pre')).toBeHidden();
  await expect(diagram.locator('[data-mermaid-output]')).toHaveCSS(
    'min-height',
    '256px'
  );
  release();
  await expect(diagram.locator('svg')).toBeVisible();
  await expect(diagram.locator('[data-mermaid-output]')).toHaveCSS(
    'min-height',
    '0px'
  );
});

test('a diagram falls back to code when Mermaid fails to load', async ({
  page,
}) => {
  await page.route(/\/mermaid\.core\./, (route) => route.abort());
  await page.goto('/docs/guides/diagrams');
  const diagram = page.locator('[data-mermaid]').first();
  await expect(diagram).toHaveAttribute('data-mermaid-state', 'failed');
  await expect(diagram.locator('pre')).toBeVisible();
});

test('a diagram stays as code without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/docs/guides/diagrams');
  await expect(page.locator('[data-mermaid] pre').first()).toBeVisible();
  await context.close();
});

test('a page without a diagram requests no Mermaid code', async ({ page }) => {
  const scripts: string[] = [];
  page.on('response', async (response) => {
    if (response.request().resourceType() === 'script') {
      scripts.push(await response.text());
    }
  });
  await page.goto('/docs/guides/search');
  await page.waitForLoadState('networkidle');
  expect(await page.locator('[data-mermaid]').count()).toBe(0);
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.some((source) => source.includes('flowchart'))).toBe(false);
});

test('invalid mermaid source stays visible as code', async ({ page }) => {
  await page.route('**/docs/guides/search', async (route) => {
    const response = await route.fetch();
    const diagram =
      '<div data-mermaid id="bad"><pre data-mermaid-source>not a diagram ((((</pre><div data-mermaid-output></div></div>';
    await route.fulfill({
      response,
      body: (await response.text()).replace('</main>', `${diagram}</main>`),
    });
  });
  await page.goto('/docs/guides/search');
  await expect(page.locator('#bad')).toHaveAttribute(
    'data-mermaid-state',
    'failed'
  );
  await expect(page.locator('#bad pre')).toBeVisible();
  await expect(page.locator('#bad svg')).toHaveCount(0);
  await expect(page.getByText('Syntax error in text')).toHaveCount(0);
});

test('LLM links prompt with the public Markdown URL', async ({ page }) => {
  await page.goto('/docs/guides/embeds');
  await page.locator('[data-copy-toggle]').click();
  const markdown = new URL('/docs/guides/embeds.md', page.url()).href;
  for (const [name, host] of [
    [/Open in ChatGPT/, 'chatgpt.com'],
    [/Open in Claude/, 'claude.ai'],
  ] as const) {
    const href = await page.getByRole('link', { name }).getAttribute('href');
    const url = new URL(href ?? '');
    expect(url.host).toBe(host);
    expect(url.searchParams.get('q')).toContain(markdown);
  }
});

test('choosing a Copy menu item closes the menu and resets its state', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/docs/guides/embeds');
  const toggle = page.locator('[data-copy-toggle]');
  const panel = page.locator('[data-copy-panel]');
  const expectClosed = async () => {
    await expect(panel).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
  };

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: /Open in Claude/ }).click();
  await (await popup).close();
  await expectClosed();

  await toggle.click();
  await panel.getByRole('button', { name: /Copy page/ }).click();
  await expectClosed();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(/^# Embeds\n/);
});

test('Escape closes the Copy menu and returns focus to the toggle', async ({
  page,
}) => {
  await page.goto('/docs/guides/embeds');
  const toggle = page.locator('[data-copy-toggle]');
  const panel = page.locator('[data-copy-panel]');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button', { name: /Copy page/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});

test('a click outside the Copy menu closes it', async ({ page }) => {
  await page.goto('/docs/guides/embeds');
  const toggle = page.locator('[data-copy-toggle]');
  const panel = page.locator('[data-copy-panel]');
  await toggle.click();
  await expect(panel).toBeVisible();
  await page.locator('h1').click();
  await expect(panel).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('the Copy page button has an accessible name on phones', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/docs/guides/embeds');
  const button = page.locator(
    '[data-copy-menu] > div:first-child > [data-copy-page]'
  );
  await expect(button).toHaveAccessibleName('Copy page');
  const results = await new AxeBuilder({ page })
    .include('[data-copy-menu]')
    .withRules(['button-name'])
    .analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('docs page ships no bridge request, form payload, React or Monaco', async ({
  page,
}) => {
  const scripts: string[] = [];
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('response', async (response) => {
    if (response.request().resourceType() === 'script') {
      scripts.push(await response.text());
    }
  });
  await page.goto('/docs/guides/embeds');
  await page.waitForLoadState('networkidle');
  expect(requests.some((url) => url.includes('/admin/bridge.js'))).toBe(false);
  expect(await page.locator('[data-tina-form]').count()).toBe(0);
  expect(scripts.some((source) => /react(-dom)?\b/i.test(source))).toBe(false);
  expect(scripts.some((source) => /monaco/i.test(source))).toBe(false);
});

test('every shipped embed renders on the fixture page', async ({ page }) => {
  await page.goto('/docs/guides/embeds');
  await expect(page.locator('details.accordion')).toHaveCount(3);
  await expect(page.locator('.callout')).toHaveCount(2);
  await expect(page.getByRole('tablist')).toBeVisible();
  await expect(page.getByText('Counter')).toBeVisible();
  await expect(page.locator('[data-recipe]')).toBeVisible();
  await expect(page.locator('dl dt').first()).toBeVisible();
  await expect(page.locator('iframe[src*="youtube.com/embed"]')).toBeVisible();
  await expect(
    page.locator('main img[src="/favicon.svg"]').first()
  ).toBeVisible();
  await expect(page.locator('.api-reference .api-endpoint')).toHaveCount(1);
});

test('search finds a known phrase in the current locale only', async ({
  page,
}) => {
  await page.goto('/docs');
  await page.getByRole('button', { name: /search/i }).click();
  await page.getByLabel('Search query').fill('quokka harbour lantern');
  await expect(page.locator('[data-search-results] a').first()).toContainText(
    'Search'
  );
  await page.goto('/docs/zh');
  await page.getByRole('button', { name: /搜索/ }).click();
  await page.getByLabel('搜索关键词').fill('quokka harbour lantern');
  await expect(page.locator('[data-search-status]')).toHaveText('没有找到结果');
});

test('search skips page chrome and the 404 page', async ({ page }) => {
  await page.goto('/docs');
  const pages = await page.evaluate(async () => {
    // A variable keeps `astro check` from resolving the path, which only
    // exists after a build.
    const pagefindUrl = '/pagefind/pagefind.js';
    const pagefind = await import(/* @vite-ignore */ pagefindUrl);
    const { results } = await pagefind.search(null);
    return Promise.all(
      results.map(async (result: { data: () => Promise<unknown> }) => {
        const { url, content } = (await result.data()) as {
          url: string;
          content: string;
        };
        return { url, content };
      })
    );
  });
  expect(pages.length).toBeGreaterThan(5);
  expect(pages.map((p) => p.url)).not.toContainEqual(
    expect.stringContaining('404')
  );
  // The Copy menu is on every docs page but isn't content.
  for (const { url, content } of pages) {
    expect(content, url).not.toContain('Open in ChatGPT');
    expect(content, url).not.toContain('Copy page as Markdown');
  }
});

test('a search result opens at the matching section', async ({ page }) => {
  await page.goto('/docs');
  await page.getByRole('button', { name: /search/i }).click();
  await page.getByLabel('Search query').fill('results are filtered');
  const result = page.locator('[data-search-results] a').first();
  await expect(result).toHaveAttribute(
    'href',
    '/docs/guides/search/#per-locale'
  );
  await result.click();
  await expect(page).toHaveURL(/\/docs\/guides\/search\/?#per-locale$/);
  await expect(page.locator('#per-locale')).toBeInViewport();
});

test('locale pages declare lang, hreflang and canonical', async ({ page }) => {
  await page.goto('/docs/zh/guides/embeds');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute('href');
  expect(canonical).toMatch(/^https?:\/\/[^/]+\/docs\/zh\/guides\/embeds$/);
  const origin = new URL(canonical ?? '').origin;
  const hreflang = (lang: string) =>
    page
      .locator(`link[rel="alternate"][hreflang="${lang}"]`)
      .getAttribute('href');
  // Absolute, on the canonical's origin, with x-default on the English page.
  expect(await hreflang('zh')).toBe(canonical);
  expect(await hreflang('en')).toBe(`${origin}/docs/guides/embeds`);
  expect(await hreflang('x-default')).toBe(`${origin}/docs/guides/embeds`);
  await page.goto('/docs/guides/embeds');
  expect(await hreflang('x-default')).toBe(`${origin}/docs/guides/embeds`);
});

test("sitemap URLs match each page's canonical, with no trailing slash", async ({
  request,
}) => {
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
  expect(locs.length).toBeGreaterThan(0);
  for (const loc of locs) expect(loc).not.toMatch(/\/$/);
  const docsLocs = locs.filter((loc) => new URL(loc).pathname !== '/');
  for (const loc of docsLocs) {
    const { pathname } = new URL(loc);
    const response = await request.get(pathname, { maxRedirects: 0 });
    expect(response.status(), pathname).toBe(200);
    const canonical = (await response.text()).match(
      /<link rel="canonical" href="([^"]*)"/
    )?.[1];
    // The fixture page with its own canonicalUrl is the only exception.
    if (pathname !== '/docs/guides/search')
      expect(canonical, pathname).toBe(loc);
  }
});

test('missing translation and unknown alias return 404', async ({
  request,
}) => {
  expect((await request.get('/docs/zh/guides/search')).status()).toBe(404);
  expect((await request.get('/docs/r/does-not-exist')).status()).toBe(404);
});

test('alias and settings redirects land on the target page', async ({
  page,
  request,
}) => {
  await page.goto('/docs/r/deploy');
  await page.waitForURL('**/docs/guides/deploying');
  await page.goto('/docs/start');
  await page.waitForURL('**/docs/getting-started/installation');
  const fallback = await request.get('/docs/start');
  expect(await fallback.text()).toContain('http-equiv="refresh"');
  const rules = await (await request.get('/_redirects')).text();
  expect(rules).toContain('/docs/r/deploy /docs/guides/deploying');
  expect(rules).toContain('/docs/start /docs/getting-started/installation');
});

test('robots.txt allows crawlers and advertises a working sitemap index', async ({
  request,
}) => {
  const response = await request.get('/robots.txt', { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/plain');
  const body = await response.text();
  expect(body).toContain('User-agent: *');
  expect(body).toContain('Allow: /');
  expect(body).not.toContain('Disallow');
  const sitemapLines = body.split('\n').filter((l) => l.startsWith('Sitemap:'));
  expect(sitemapLines).toHaveLength(1);
  const url = new URL(sitemapLines[0].slice('Sitemap:'.length).trim());
  expect(url.protocol).toMatch(/^https?:$/);
  expect(url.pathname).toBe('/sitemap-index.xml');
  // The fixture site URL is not the test server's origin, so fetch by path.
  const index = await request.get(url.pathname);
  expect(index.status()).toBe(200);
  expect(await index.text()).toContain('sitemap-0.xml');
});

test('every docs page is available as Markdown', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const urls = [...sitemap.matchAll(/<loc>[^<]*?(\/docs[^<]*)<\/loc>/g)].map(
    (m) => m[1].replace(/\/$/, '')
  );
  expect(urls).toHaveLength(20);
  for (const url of urls) {
    const path = `${url}.md`;
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['content-type'], path).toContain('text/markdown');
  }
});

test('a locale index is at /docs.md and /docs/index.md, and pages link the first', async ({
  page,
  request,
}) => {
  for (const prefix of ['/docs', '/docs/zh']) {
    const short = await request.get(`${prefix}.md`);
    const long = await request.get(`${prefix}/index.md`);
    expect(short.status(), prefix).toBe(200);
    expect(long.status(), prefix).toBe(200);
    expect(await short.text()).toBe(await long.text());
    await page.goto(prefix);
    await expect(
      page.locator('link[rel="alternate"][type="text/markdown"]')
    ).toHaveAttribute('href', `${prefix}.md`);
  }
});

test('Markdown output keeps blockquotes, nested fences and the file tree', async ({
  request,
}) => {
  const markdown = await (await request.get('/docs/guides/embeds.md')).text();
  expect(markdown).toContain(
    '> A blockquote with **bold** text and a [link](/docs).'
  );
  expect(markdown).toContain(
    '````md\nA fence inside a fence:\n\n```js\nconst nested = true;\n```\n````'
  );
  expect(markdown).toContain(
    '```\nsrc/\n  pages/\n    index.astro\n```\n\n_A small tree_'
  );
});

test('an endpoint page in Markdown lists its fields', async ({ request }) => {
  const markdown = await (
    await request.get('/docs/api-documentation/items/post-items.md')
  ).text();
  expect(markdown).toContain('  - `name` (string, required)');
  expect(markdown).toContain('    - `email` (string (email))');
  expect(markdown).toContain('"name": "Widget"');
});

test('headings get unique ids, including non-Latin ones', async ({ page }) => {
  await page.goto('/docs/guides/locales');
  const ids = await page
    .locator('main h2')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(ids).toEqual(['中文标题', '中文标题-1']);
});

test('headings named like layout ids leave the skip link, menu and theme label alone', async ({
  page,
}) => {
  await page.goto('/docs/guides/headings');
  const ids = await page
    .locator('[id]')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  const headings = await page
    .locator('main h2')
    .evaluateAll((els) => els.map((el) => el.id));
  expect(headings).toEqual([
    'content-1',
    'mobile-nav-1',
    'theme-name-1',
    'read-the-installation-guide-first',
    'content-2',
  ]);
  // The contents list links to the same ids the headings carry.
  const tocLinks = await page
    .locator('[data-toc-id] a')
    .evaluateAll((els) => els.map((el) => el.getAttribute('href')));
  expect(tocLinks).toEqual(headings.map((id) => `#${id}`));

  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' })
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#content$/);
  await expect(page.locator(':target')).toHaveJSProperty('tagName', 'MAIN');

  await expect(page.getByLabel('Theme', { exact: true })).toHaveJSProperty(
    'tagName',
    'SELECT'
  );

  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(
    page.getByRole('button', { name: 'Close navigation' })
  ).toBeVisible();
});

test('a heading with a link in it renders no nested links', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/docs/guides/headings')).text();
  let depth = 0;
  let deepest = 0;
  for (const [tag] of html.matchAll(/<a[\s>]|<\/a>/g)) {
    depth += tag === '</a>' ? -1 : 1;
    deepest = Math.max(deepest, depth);
  }
  expect(deepest).toBe(1);

  await page.goto('/docs/guides/headings');
  const heading = page.locator('main h2#read-the-installation-guide-first');
  await expect(heading).toHaveText('Read the installation guide first');
  await expect(heading.getByRole('link')).toHaveAttribute(
    'href',
    '/docs/getting-started/installation'
  );
  await expect(
    page.getByRole('link', {
      name: 'Section titled “Read the installation guide first”',
    })
  ).toHaveAttribute('href', '#read-the-installation-guide-first');
});

/** Resolves once the page has stopped scrolling for a moment. */
const scrollSettled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = -1;
        const check = () => {
          if (window.scrollY === last) return resolve();
          last = window.scrollY;
          setTimeout(check, 300);
        };
        check();
      })
  );

// The page ends with two short sections, so neither heading can scroll to the top.
test('a clicked table of contents item stays active after its scroll', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/editing-content');
  const toc = page.locator('[data-toc]');
  await toc.locator('a[href="#rebuild-after-saving"]').click();
  await scrollSettled(page);
  await expect(toc.locator('.toc-item[data-active]')).toHaveAttribute(
    'data-toc-id',
    'rebuild-after-saving'
  );
});

test('the last table of contents item is active at the bottom of the page', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/editing-content');
  await page.evaluate(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: 'instant',
    })
  );
  await scrollSettled(page);
  await expect(
    page.locator('[data-toc] .toc-item[data-active]')
  ).toHaveAttribute('data-toc-id', 'rebuild-after-saving-1');
});

test('accordion, tabs and search dialog work by keyboard', async ({ page }) => {
  await page.goto('/docs/guides/embeds');
  const summary = page.locator('details.accordion summary').first();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('details.accordion').first()).toHaveAttribute(
    'open',
    ''
  );

  const tabs = page.getByRole('tab');
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.nth(1)).toBeFocused();

  await page.keyboard.press('Control+Home');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('/');
  await expect(page.getByLabel('Search query')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Search query')).toBeHidden();
});

test('the mobile menu is a modal: page stays put and Escape returns focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs/guides/embeds');
  const open = page.getByRole('button', { name: 'Open navigation' });
  await open.click();
  const menu = page.getByRole('dialog', { name: 'Navigation' });
  await expect(menu).toBeVisible();
  await expect(open).toHaveAttribute('aria-expanded', 'true');

  await page.mouse.move(40, 600);
  await page.mouse.wheel(0, 800);
  // Give a scroll that shouldn't happen time to land.
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.keyboard.press('Tab');
  await expect(menu.locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-expanded', 'false');
});

test('the kebab menu and tab picker report aria-expanded and close on Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/docs/guides/embeds');
  const kebab = page.getByRole('button', { name: 'More links' });
  await kebab.click();
  await expect(kebab).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-kebab-panel]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-kebab-panel]')).toBeHidden();
  await expect(kebab).toHaveAttribute('aria-expanded', 'false');
  await expect(kebab).toBeFocused();

  await page.getByRole('button', { name: 'Open navigation' }).click();
  const picker = page.locator('[data-tab-picker-toggle]');
  await picker.click();
  await expect(picker).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-tab-picker-list]')).toBeVisible();
  // Escape closes the picker first and leaves the menu open.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tab-picker-list]')).toBeHidden();
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
  await expect(picker).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
});

test('image links and type definitions pass axe, light and dark', async ({
  page,
}) => {
  for (const dark of [false, true]) {
    // Load each scheme fresh: toggling the class live starts colour
    // transitions that axe can sample half way through.
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await page.goto('/docs/guides/embeds');
    await expect(page.locator('html')).toHaveClass(
      dark ? /\bdark\b/ : /^(?!.*\bdark\b)/
    );
    await expect(
      page.getByRole('link', { name: 'Open image: No alt text' })
    ).toBeVisible();
    const results = await new AxeBuilder({ page })
      .include('main a.card-link')
      .include('main dl')
      .analyze();
    expect(
      results.violations.map((v) => `${dark ? 'dark' : 'light'} ${v.id}`)
    ).toEqual([]);
  }
});

test('a docs page has no serious accessibility violations', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/editing-content');
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical'
  );
  expect(serious.map((v) => v.id)).toEqual([]);
});

test('theme is set before first paint', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'dark' });
  const page = await context.newPage();
  await page.goto('/docs');
  expect(
    await page.evaluate(() =>
      document.documentElement.classList.contains('dark')
    )
  ).toBe(true);
  await context.close();
});

test('the header theme toggle flips the theme and remembers it', async ({
  page,
}) => {
  await page.goto('/docs');
  const isDark = () =>
    page.evaluate(() => document.documentElement.classList.contains('dark'));
  const dark = await isDark();
  const toggle = page.locator('header [data-theme-toggle]');
  await toggle.click();
  await expect.poll(isDark).toBe(!dark);
  await page.reload();
  expect(await isDark()).toBe(!dark);
  await toggle.click();
  await expect.poll(isDark).toBe(dark);
});

test('a folder index page and its nested sidebar link resolve', async ({
  page,
  request,
}) => {
  await page.goto('/docs/reference/advanced');
  await expect(page.locator('h1')).toHaveText('Advanced');
  await expect(page.locator('aside a[aria-current="page"]')).toHaveText(
    'Advanced'
  );
  const markdown = await request.get('/docs/reference/advanced.md');
  expect(markdown.status()).toBe(200);
});

test('the header tab bar marks the section of the current page', async ({
  page,
}) => {
  await page.goto('/docs/getting-started/installation');
  const tabs = page.getByRole('navigation', { name: 'Sections' }).locator('a');
  await expect(tabs).toHaveCount(3);
  const state = (index: number) =>
    tabs.nth(index).evaluate((el) => ({
      current: el.getAttribute('aria-current'),
      underline: getComputedStyle(el).textDecorationLine,
      bar: getComputedStyle(el, '::after').width,
    }));
  const first = await state(0);
  const second = await state(1);
  expect(first).toMatchObject({ current: null, underline: 'none', bar: '0px' });
  expect(second.current).toBe('page');
  expect(second.underline).toBe('none');
  expect(second.bar).not.toBe('0px');
});

test('every image on the fixture pages loads', async ({ page, request }) => {
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const pages = [
    ...[...sitemap.matchAll(/<loc>[^<]*?(\/docs[^<]*)<\/loc>/g)].map(
      (match) => match[1]
    ),
    '/this-page-does-not-exist',
  ];
  expect(pages).toHaveLength(21);
  const sources = new Set<string>();
  const undecodable = new Set<string>();
  for (const path of pages) {
    await page.goto(path);
    const found = await page.evaluate(async () => {
      for (const img of document.images) img.loading = 'eager';
      const failed = await Promise.all(
        [...document.images].map((img) =>
          img.decode().then(
            () => '',
            () => img.getAttribute('src') ?? ''
          )
        )
      );
      const og = [
        ...document.querySelectorAll<HTMLMetaElement>(
          'meta[property="og:image"]'
        ),
      ].map((meta) => new URL(meta.content).pathname);
      return {
        failed: failed.filter(Boolean),
        sources: [
          ...[...document.images].map((img) => img.getAttribute('src') ?? ''),
          ...og,
        ],
      };
    });
    for (const src of found.failed) undecodable.add(src);
    for (const src of found.sources) sources.add(src);
  }
  // The header logo is on every page, so this only shows the crawl found images.
  expect(sources).toContain('/favicon.svg');
  expect([...undecodable]).toEqual([]);
  const broken: string[] = [];
  for (const src of sources) {
    const response = await request.get(src);
    const type = response.headers()['content-type'] ?? '';
    if (!response.ok() || !type.startsWith('image/')) {
      broken.push(`${src} ${response.status()} ${type}`);
    }
  }
  expect(broken).toEqual([]);
});

test('each locale shows only its own sidebar', async ({ page }) => {
  await page.goto('/docs/zh');
  const zh = page.locator('aside');
  await expect(zh.locator('a').first()).toBeVisible();
  await expect(zh).toContainText('简介');

  await page.goto('/docs');
  const en = page.locator('aside');
  await expect(en.locator('a').first()).toBeVisible();
  await expect(en).not.toContainText('简介');
  await expect(en.locator('a[href^="/docs/zh"]')).toHaveCount(0);
});

test('the 404 page keeps the English sidebar', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');
  const sidebar = page.locator('aside');
  await expect(sidebar.locator('a').first()).toBeVisible();
  await expect(sidebar).not.toContainText('简介');
});

const metaValues = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll((els) => els.map((el) => el.getAttribute('content') ?? ''));

test('seo.description wins and is escaped in all three description tags', async ({
  page,
}) => {
  await page.goto('/docs/guides/deploying');
  const expected = 'Deploy a "static" site or a <Node> host.';
  for (const selector of [
    'meta[name="description"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
  ]) {
    expect(await metaValues(page, selector)).toEqual([expected]);
  }
  const source = await (
    await page.request.get('/docs/guides/deploying')
  ).text();
  expect(source).toContain('Deploy a &quot;static&quot; site');
});

test('a page without seo.description gets a plain-text excerpt', async ({
  page,
}) => {
  await page.goto('/docs/guides/search');
  const prefix =
    'Search uses Pagefind, built after astro build. Try the phrase quokka harbour lantern to find this page.';
  for (const selector of [
    'meta[name="description"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
  ]) {
    const [value] = await metaValues(page, selector);
    expect(Array.from(value).length).toBeLessThanOrEqual(140);
    expect(value.startsWith(prefix)).toBe(true);
    expect(value).not.toMatch(/[*`#<]/);
  }
});

test('an embed-only page falls back to the site description', async ({
  page,
}) => {
  await page.goto('/docs/zh/guides/embeds');
  expect(await metaValues(page, 'meta[name="description"]')).toEqual([
    'Content for the end-to-end tests',
  ]);
  expect(await metaValues(page, 'meta[property="og:description"]')).toEqual([
    'Content for the end-to-end tests',
  ]);
});

test('a long Chinese excerpt is cut at punctuation within 140 characters', async ({
  page,
}) => {
  await page.goto('/docs/zh');
  const [description] = await metaValues(page, 'meta[name="description"]');
  const chars = Array.from(description);
  expect(chars.length).toBeLessThanOrEqual(140);
  expect(description.endsWith('…')).toBe(true);
  expect(description).toContain('纯文本构建');
  expect(chars.at(-2)).toMatch(/[。，；！？、]/);
});

test('docs pages emit the Open Graph and Twitter tag set', async ({ page }) => {
  await page.goto('/docs/guides/search');
  const one = async (selector: string) => {
    const values = await metaValues(page, selector);
    expect(values).toHaveLength(1);
    return values[0];
  };
  expect(await one('meta[property="og:title"]')).toBe('Search');
  expect(await one('meta[name="twitter:title"]')).toBe('Search');
  expect(await one('meta[property="og:type"]')).toBe('article');
  expect(await one('meta[property="og:site_name"]')).toBe('Fixture Docs');
  expect(await one('meta[name="twitter:card"]')).toBe('summary_large_image');
  expect(await one('meta[name="twitter:site"]')).toBe('@fixturedocs');
  expect(await metaValues(page, 'meta[name="twitter:image"]')).toHaveLength(0);
  // Settings publisher, application name and keywords
  expect(await one('meta[name="application-name"]')).toBe('Fixture Docs');
  expect(await one('meta[name="publisher"]')).toBe('Fixture');
  expect(await one('meta[name="keywords"]')).toBe('fixture, docs');
  const canonical = await page
    .locator('link[rel="canonical"]')
    .getAttribute('href');
  expect(await one('meta[property="og:url"]')).toBe(canonical);
});

test('the 404 page emits no page-level social tags and a summary card', async ({
  page,
}) => {
  await page.goto('/this-page-does-not-exist');
  expect(await metaValues(page, 'meta[property="og:title"]')).toEqual([
    'Page not found',
  ]);
  expect(await metaValues(page, 'meta[name="twitter:title"]')).toEqual([
    'Page not found',
  ]);
  expect(await metaValues(page, 'meta[property="og:site_name"]')).toEqual([
    'Fixture Docs',
  ]);
  expect(await metaValues(page, 'meta[name="twitter:card"]')).toEqual([
    'summary',
  ]);
  for (const selector of [
    'meta[property="og:url"]',
    'meta[property="og:type"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
    'meta[name="description"]',
  ]) {
    expect(await metaValues(page, selector)).toHaveLength(0);
  }
});

// The host serves this build output for server errors; only the file itself
// can be checked here, since no route fails on demand in the fixture.
test('the server error page is built, with navigation, and kept out of search and the sitemap', async ({
  page,
  request,
}) => {
  await page.goto('/500.html');
  await expect(page.locator('h1')).toHaveText('Something went wrong');
  await expect(page.locator('main[data-pagefind-body]')).toHaveCount(0);
  await expect(page.locator('header')).toBeVisible();
  const sitemap = await request.get('/sitemap-0.xml');
  expect(await sitemap.text()).not.toContain('/500');
});

test('without GitHub variables a docs page has no last-updated line', async ({
  page,
}) => {
  await page.goto('/docs/guides/embeds');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('[data-last-updated]')).toHaveCount(0);
});

// --- API reference ---------------------------------------------------------

const allRoutes = '/docs/api-documentation/all-routes';
const endpointPage = '/docs/api-documentation/items/post-items';

test('the all-routes page lists every endpoint with its parameters and responses', async ({
  page,
}) => {
  await page.goto(allRoutes);
  const endpoints = page.locator('.api-endpoint');
  await expect(endpoints).toHaveCount(6);
  const list = endpoints.first();
  await expect(list.getByRole('heading', { level: 3 })).toContainText('/items');
  await expect(list).toContainText('List items');
  await expect(list).toContainText('limit');
  await expect(list).toContainText('integer (int32)');
  await expect(list).toContainText('header parameters');
  await expect(list).toContainText('Unexpected error');
  // Path-item parameter on the DELETE, and the GET's override of it
  await expect(endpoints.nth(3)).toContainText('Shared item id');
  await expect(endpoints.nth(2)).toContainText('Overridden item id');
  await expect(endpoints.nth(2)).not.toContainText('Shared item id');
  // $ref'd request body and response
  await expect(endpoints.nth(1)).toContainText('application/json');
  await expect(endpoints.nth(1)).toContainText('Item not found');
});

test('an embed naming one endpoint renders just that one, method in any case', async ({
  page,
}) => {
  await page.goto('/docs/api-documentation/overview');
  await expect(page.locator('.api-endpoint')).toHaveCount(1);
  await expect(page.locator('.api-endpoint h3')).toContainText('GET');
  await expect(page.locator('.api-endpoint h3')).toContainText('/items');
});

test('nested schemas and responses are details that toggle by keyboard, with or without JavaScript', async ({
  browser,
}) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await page.goto(allRoutes);
    const post = page.locator('.api-endpoint').nth(1);
    const nested = post
      .locator('details')
      .filter({ hasText: 'Show properties' });
    expect(await nested.count()).toBeGreaterThan(1);
    await expect(nested.first()).not.toHaveAttribute('open', '');
    const ok = page.locator('.api-endpoint').first().locator('details').first();
    await expect(ok).toHaveAttribute('open', '');
    const fallback = page
      .locator('.api-endpoint')
      .first()
      .locator('details')
      .last();
    await expect(fallback).toContainText('default');
    await expect(fallback).not.toHaveAttribute('open', '');
    // Enter on a focused summary toggles it (native behaviour)
    const summary = nested.first().locator('summary').first();
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(nested.first()).toHaveAttribute('open', '');
    await context.close();
  }
});

test('long property names wrap on a phone, in light and dark, nested one and two levels deep', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const dark of [false, true]) {
    await page.goto(endpointPage);
    await page.evaluate((on) => {
      document.documentElement.classList.toggle('dark', on);
      for (const d of document.querySelectorAll('details')) d.open = true;
    }, dark);
    const long = page.locator('.api-endpoint code', {
      hasText: 'equipmentSafeWorkingDistanceBritishStandard',
    });
    // One name at the owner level, one inside owner.address
    await expect(long).toHaveCount(2);
    for (const code of await long.all()) {
      const fits = await code.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.right <= window.innerWidth && el.scrollWidth <= el.clientWidth + 1
        );
      });
      expect(fits, `a long name fits (dark: ${dark})`).toBe(true);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
  }
});

test('long type and format text wraps on a phone, in light and dark: parameter, property and nested rows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const dark of [false, true]) {
    await page.goto(endpointPage);
    await page.evaluate((on) => {
      document.documentElement.classList.toggle('dark', on);
      for (const d of document.querySelectorAll('details')) d.open = true;
    }, dark);
    // Nothing inside the endpoint passes the viewport or is clipped by its parent
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('.api-endpoint *')]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return box.width > 0 && box.right > window.innerWidth + 0.5;
        })
        .map(
          (el) =>
            `${el.tagName}.${el.className}: ${el.textContent?.slice(0, 40)}`
        )
    );
    expect(clipped, `nothing passes the viewport (dark: ${dark})`).toEqual([]);
    // The whole type text, including `[]`, is laid out inside its row
    for (const text of [
      'GroundBorneComplianceTablePageReceiverVM[]',
      `string (uuid-${'x'.repeat(60)})`,
    ]) {
      const spans = page.locator('.api-endpoint span.font-mono', {
        hasText: text,
      });
      expect(await spans.count(), `${text} is on the page`).toBeGreaterThan(0);
      for (const span of await spans.all()) {
        const fits = await span.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return (
            box.right <= window.innerWidth &&
            el.scrollWidth <= el.clientWidth + 1
          );
        });
        expect(fits, `${text} fits (dark: ${dark})`).toBe(true);
      }
    }
  }
});

test('parameter rows are inset from the card border', async ({ page }) => {
  await page.goto(allRoutes);
  const list = page
    .locator('.api-endpoint')
    .filter({ hasText: 'Parameters' })
    .locator('ul')
    .first();
  const inset = await list.evaluate((ul) => {
    const row = ul.querySelector('li')?.getBoundingClientRect();
    return row ? row.left - ul.getBoundingClientRect().left : -1;
  });
  expect(inset).toBeGreaterThanOrEqual(12);
});

test('a property written as allOf around one $ref shows the referenced type and enum', async ({
  page,
}) => {
  await page.goto(allRoutes);
  const status = page
    .locator('.api-endpoint li')
    .filter({ hasText: 'Lifecycle state' })
    .last();
  await expect(status).toContainText('string (slug)');
  await expect(status).toContainText('Enum: active, archived');
  await expect(status).toContainText('Lifecycle state');
});

test('schema text is escaped: a script description and a <b> enum add no elements', async ({
  page,
}) => {
  await page.goto(allRoutes);
  await expect(page.locator('.api-reference')).toContainText(
    '<script>window.__pwned = true</script>'
  );
  await expect(page.locator('.api-reference')).toContainText('<b>bold</b>');
  expect(await page.locator('.api-reference script').count()).toBe(0);
  expect(await page.locator('.api-reference b').count()).toBe(0);
  expect(
    await page.evaluate(() => 'x' in window && (window as never)['__pwned'])
  ).toBeFalsy();
});

test('a recursive schema ends at its second occurrence, by name', async ({
  page,
}) => {
  await page.goto(allRoutes);
  const tree = page
    .locator('.api-endpoint')
    .filter({ hasText: 'Get the tree' });
  await expect(tree).toContainText('Recursive: see Node above');
});

test('endpoint pages and the all-routes page request the same scripts as a docs page', async ({
  page,
}) => {
  const scriptsOf = async (path: string) => {
    const urls: string[] = [];
    const listener = (request: { url(): string; resourceType(): string }) => {
      if (request.resourceType() === 'script') urls.push(request.url());
    };
    page.on('request', listener);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    page.off('request', listener);
    return [...new Set(urls)].sort();
  };
  const docs = await scriptsOf('/docs/getting-started/editing-content');
  expect(docs.length).toBeGreaterThan(0);
  expect(await scriptsOf(endpointPage)).toEqual(docs);
  expect(await scriptsOf(allRoutes)).toEqual(docs);
});

test('the API tab is current on an endpoint page and the sidebar shows groups with method badges', async ({
  page,
}) => {
  await page.goto(endpointPage);
  const tab = page.getByRole('navigation', { name: 'Sections' }).locator('a');
  await expect(tab).toHaveCount(3);
  await expect(tab.nth(2)).toHaveText('API');
  await expect(tab.nth(2)).toHaveAttribute('aria-current', 'page');
  const sidebar = page.locator('aside');
  await expect(sidebar).toContainText('Items');
  const link = sidebar.locator(
    'a[href="/docs/api-documentation/items/get-items"]'
  );
  await expect(link).toContainText('GET');
  await expect(link).toContainText('List items');
  await expect(
    sidebar.locator('a[href="/docs/api-documentation/items/post-items"]')
  ).toHaveAttribute('aria-current', 'page');
  // The group with no tag is skipped
  await expect(sidebar.locator('a[href*="/api-documentation/"]')).toHaveCount(
    4 + 2
  );
});

test('an endpoint page has no serious accessibility violations, light or dark', async ({
  page,
}) => {
  for (const dark of [false, true]) {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await page.goto(endpointPage);
    await page.evaluate((isDark) => {
      document.documentElement.classList.toggle('dark', isDark);
    }, dark);
    const results = await new AxeBuilder({ page }).analyze();
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical'
    );
    expect(serious.map((v) => `${dark ? 'dark' : 'light'} ${v.id}`)).toEqual(
      []
    );
  }
});

test('an endpoint page has the endpoint as h1, breadcrumbs, previous/next and a contents list', async ({
  page,
}) => {
  await page.goto(endpointPage);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Create an item'
  );
  await expect(
    page.getByRole('navigation', { name: 'Breadcrumb' })
  ).toContainText('Items');
  await expect(page.locator('a[rel="prev"]')).toHaveAttribute(
    'href',
    '/docs/api-documentation/items/get-items'
  );
  // The hand-written page that replaces the generated GET /items/{itemId}
  await expect(page.locator('a[rel="next"]')).toHaveAttribute(
    'href',
    '/docs/api-documentation/items/get-items-itemid'
  );
  await expect(
    page
      .getByRole('complementary', { name: 'On this page' })
      .or(page.getByLabel('On this page'))
  ).toContainText('Request body');
  await expect(
    page.getByRole('heading', { level: 2, name: 'Responses' })
  ).toBeVisible();
});

test('a docs page at an endpoint URL replaces the generated page', async ({
  page,
}) => {
  await page.goto('/docs/api-documentation/items/get-items-itemid');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Get an item (hand-written)'
  );
  await expect(page.getByText('Items are looked up by id.')).toBeVisible();
  await expect(
    page.locator(
      'aside a[href="/docs/api-documentation/items/get-items-itemid"]'
    )
  ).toHaveCount(1);
});

test('an endpoint page declares lang, canonical, Markdown alternate and social tags', async ({
  page,
  request,
}) => {
  await page.goto(endpointPage);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/docs\/api-documentation\/items\/post-items$/
  );
  await expect(
    page.locator('link[rel="alternate"][type="text/markdown"]')
  ).toHaveAttribute('href', `${endpointPage}.md`);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Create an item'
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveCount(1);
  await expect(page).toHaveTitle(/^Create an item \| /);
  const markdown = await (await request.get(`${endpointPage}.md`)).text();
  expect(markdown.startsWith('# Create an item')).toBe(true);
  expect(markdown).toContain('### POST /items');
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  expect(sitemap).toContain(endpointPage);
});

test('search finds an endpoint by a phrase in its summary', async ({
  page,
}) => {
  await page.goto('/docs');
  await page.getByRole('button', { name: /search/i }).click();
  await page.getByLabel('Search query').fill('Create an item');
  await expect(
    page.locator(`[data-search-results] a[href*="items/post-items"]`).first()
  ).toBeVisible();
});

test('the Markdown form of a page with the embed lists each endpoint in plain Markdown', async ({
  request,
}) => {
  const markdown = await (await request.get(`${allRoutes}.md`)).text();
  for (const heading of [
    '### GET /items',
    '### POST /items',
    '### GET /items/{itemId}',
    '### DELETE /items/{itemId}',
    '### GET /tree',
    '### GET /health',
  ]) {
    expect(markdown).toContain(heading);
  }
  expect(markdown).toContain(
    '- `limit` (query, integer (int32)) – Maximum number of items'
  );
  expect(markdown).toContain('- `404` – Item not found');
  expect(markdown).not.toContain('<details');
});

test('an embed with nothing chosen renders nothing on the public page', async ({
  page,
}) => {
  await page.goto('/docs/api-documentation/empty');
  await expect(page.getByText('The end.')).toBeVisible();
  await expect(page.locator('.api-reference')).toHaveCount(0);
  await expect(page.getByText('Choose a schema')).toHaveCount(0);
});

test('the 404 page shows the API tab', async ({ page }) => {
  await page.goto('/this-page-does-not-exist');
  await expect(
    page.getByRole('navigation', { name: 'Sections' }).locator('a').nth(2)
  ).toHaveText('API');
});

test('a site with no custom colours ships no colour override', async ({
  page,
}) => {
  await page.goto('/docs');
  await expect(page.locator('style[data-site-colors]')).toHaveCount(0);
});

const contrast = (a: string, b: string) => {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('highlighted, diff and recipe lines keep their background in dark mode', async ({
  page,
}) => {
  await page.goto('/docs/guides/embeds');
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.locator('[data-recipe-step]').nth(1).click();
  for (const selector of [
    '.line.highlighted',
    '.line.diff.add',
    '.line.diff.remove',
    '.line.recipe-hl',
  ]) {
    const background = await page
      .locator(selector)
      .first()
      .evaluate((line) => getComputedStyle(line).backgroundColor);
    expect(background, selector).not.toBe('rgba(0, 0, 0, 0)');
  }
});

test('recipe steps are numbered once and the open step is readable in light and dark', async ({
  page,
}) => {
  await page.goto('/docs/guides/embeds');
  const step = page.locator('[data-recipe-step]').nth(1);
  await expect(page.locator('[data-recipe] li').first()).toHaveCSS(
    'list-style-type',
    'none'
  );
  await expect(step).toContainText('2. Increment');
  await step.click();
  for (const dark of [false, true]) {
    await page.evaluate(
      (on) => document.documentElement.classList.toggle('dark', on),
      dark
    );
    const { background, text } = await step.evaluate((el) => ({
      background: getComputedStyle(el).backgroundColor,
      text: getComputedStyle(el.querySelector('.recipe-step-text')!).color,
    }));
    expect(contrast(background, text), `dark: ${dark}`).toBeGreaterThanOrEqual(
      4.5
    );
  }
});

test('code tabs and their copy button fit a 320px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/docs/guides/embeds');
  const card = page.locator('[data-tabs] > div').first();
  const cardBox = (await card.boundingBox())!;
  expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(320);
  const copyBox = (await card.locator('[data-copy]').boundingBox())!;
  expect(copyBox.x + copyBox.width).toBeLessThanOrEqual(
    cardBox.x + cardBox.width
  );
  // The last tab can be scrolled fully into view, left of the copy button.
  const tablistBox = (await card.getByRole('tablist').boundingBox())!;
  expect(tablistBox.x + tablistBox.width).toBeLessThanOrEqual(copyBox.x + 1);
  const last = card.getByRole('tab').last();
  await last.scrollIntoViewIfNeeded();
  const lastBox = (await last.boundingBox())!;
  expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(
    tablistBox.x + tablistBox.width + 1
  );
});

test('the code block copy button shows without hover on touch devices', async ({
  browser,
  page,
}) => {
  const copy = '[data-copy-root] > button[data-copy]';
  await page.goto('/docs/guides/embeds');
  await expect(page.locator(copy).first()).toHaveCSS('opacity', '0');

  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 800 },
  });
  const touch = await context.newPage();
  await touch.goto(new URL('/docs/guides/embeds', page.url()).href);
  expect(await touch.evaluate(() => matchMedia('(hover: none)').matches)).toBe(
    true
  );
  await expect(touch.locator(copy).first()).toHaveCSS('opacity', '1');
  await context.close();
});

test('the header fits a 320px screen with the menu button fully visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const url of ['/docs', '/docs/zh']) {
    await page.goto(url);
    const width = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(width, url).toBeLessThanOrEqual(320);
    const box = await page.locator('[data-mobile-nav-open]').boundingBox();
    expect(box && box.x + box.width, url).toBeLessThanOrEqual(320);
  }
});

test('zh pages show the interface text in Chinese', async ({ page }) => {
  await page.goto('/docs/zh/guides/embeds');
  await expect(page.locator('[data-search-open]')).toContainText('搜索...');
  await expect(page.locator('[data-copy-label]')).toHaveText('复制');
  await expect(page.getByRole('navigation', { name: '翻页' })).toContainText(
    '上一页'
  );
  await page.locator('[data-search-open]').click();
  await expect(page.locator('[data-search-input]')).toHaveAttribute(
    'placeholder',
    '搜索...'
  );
  await page.locator('[data-search-input]').fill('zzzzqqq');
  await expect(page.locator('[data-search-status]')).toHaveText('没有找到结果');
});

test('the zh 404 page is in Chinese with the zh sidebar', async ({ page }) => {
  await page.goto('/docs/zh/404');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
  await expect(page.locator('h1')).toHaveText('页面未找到');
  await expect(page.getByRole('link', { name: '返回文档' })).toHaveAttribute(
    'href',
    '/docs/zh'
  );
  await expect(page.locator('aside')).toContainText('简介');
  const sitemap = await page.request.get('/sitemap-0.xml');
  expect(await sitemap.text()).not.toContain('/404');
});

test('the 404 image is shown whole, not cropped to a square', async ({
  page,
}) => {
  await page.goto('/this-page-does-not-exist');
  const img = page.locator('main img[src="/img/404-image.jpg"]');
  await expect(img).toBeVisible();
  const { shown, natural, fit } = await img.evaluate(
    (el: HTMLImageElement) => ({
      shown: el.clientWidth / el.clientHeight,
      natural: el.naturalWidth / el.naturalHeight,
      fit: getComputedStyle(el).objectFit,
    })
  );
  expect(fit).not.toBe('cover');
  expect(Math.abs(shown - natural)).toBeLessThan(0.02);
});

test('file tree folders collapse and expand by mouse and keyboard', async ({
  page,
}) => {
  await page.goto('/docs/guides/embeds');
  const tree = page.locator('figure').filter({ hasText: 'A small tree' });
  const src = tree.locator('details').first();
  const file = tree.getByText('index.astro');
  await expect(src).toHaveAttribute('open', '');
  await expect(file).toBeVisible();
  await src.locator('> summary').click();
  await expect(file).toBeHidden();
  await src.locator('> summary').focus();
  await page.keyboard.press('Enter');
  await expect(file).toBeVisible();
});

test('an array query parameter shows its items enum', async ({ page }) => {
  await page.goto('/docs/api-documentation/items/get-items');
  const tags = page
    .locator('.api-endpoint li')
    .filter({ hasText: 'Filter by tag' });
  await expect(tags).toContainText('string[]');
  await expect(tags).toContainText('Enum: red, green');
});
