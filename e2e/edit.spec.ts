import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';

// Fail a navigation test on any page error or console.error
const failOnErrors = (page: Page, ignoreUrl?: RegExp) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (ignoreUrl?.test(message.location().url)) return;
    // Tina's npm version check fails whenever a test navigates mid-request
    if (message.text().startsWith('Error fetching latest version')) return;
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
};

const enNav =
  '/admin/index.html#/collections/edit/navigationBar/docs-navigation-bar';
const zhNav =
  '/admin/index.html#/collections/edit/navigationBarZh/docs-navigation-bar-zh';

const enterEditMode = (page: Page) =>
  page.getByRole('button', { name: 'Enter Edit Mode' }).click();

/** Opens a navigation form and its first page picker; returns the picker's groups and options. */
const pickerOptions = async (page: Page, url: string) => {
  await page.goto(url);
  await enterEditMode(page);
  await page.getByText('Docs Tab', { exact: true }).first().click();
  await page.getByText(/^🗂️/).first().click();
  await page.getByText(/^🔗/).first().click();
  await page.locator('[role=combobox]').first().click();
  const groups = await page.locator('[cmdk-group-heading]').allTextContents();
  const options = await page.locator('[cmdk-item]').allTextContents();
  return { groups, options };
};

test('the zh navigation picker offers only zh docs', async ({ page }) => {
  const errors = failOnErrors(page);
  const { groups, options } = await pickerOptions(page, zhNav);
  expect(groups).toEqual(['docsZh']);
  expect(options.length).toBeGreaterThan(0);
  for (const option of options) expect(option).toMatch(/^content\/docs-zh\//);
  expect(errors).toEqual([]);
});

test('the en navigation picker offers only en docs', async ({ page }) => {
  const errors = failOnErrors(page);
  const { groups, options } = await pickerOptions(page, enNav);
  expect(groups).toEqual(['docs']);
  expect(options.length).toBeGreaterThan(0);
  for (const option of options) expect(option).toMatch(/^content\/docs\//);
  expect(errors).toEqual([]);
});

test('each navigation has its own side-menu entry that opens its form', async ({
  page,
}) => {
  const errors = failOnErrors(page);
  await page.goto('/admin/index.html#/');
  await enterEditMode(page);
  for (const [label, hash] of [
    ['Navigation Bar', 'collections/navigationBar'],
    ['Navigation Bar (中文)', 'collections/navigationBarZh'],
  ] as const) {
    await page.goto('/admin/index.html#/');
    await page.getByLabel('Open navigation menu').click();
    const entry = page.locator(`a[href*="${hash}"]`).first();
    await expect(entry).toContainText(label);
    await entry.click();
    await expect(
      page.getByText('Docs Tab', { exact: true }).first()
    ).toBeVisible();
    // The collection allows neither creating nor deleting its document
    await expect(page.getByRole('button', { name: /^Create New/ })).toHaveCount(
      0
    );
    await expect(page.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('a navigation form cannot be opened under the other locale', async ({
  page,
}) => {
  for (const url of [
    '/admin/index.html#/collections/edit/navigationBar/docs-navigation-bar-zh',
    '/admin/index.html#/collections/edit/navigationBarZh/docs-navigation-bar',
  ]) {
    await page.goto(url);
    await page.reload();
    const enter = page.getByRole('button', { name: 'Enter Edit Mode' });
    const rejected = page.getByText('Unable to find record');
    await enter.or(rejected).first().waitFor();
    if (await enter.isVisible()) await enter.click();
    await expect(page.getByText('Unable to find record')).toBeVisible();
    await expect(page.locator('input[name="lightModeLogo"]')).toHaveCount(0);
  }
});

test('the nav island returns each locale its own links', async ({
  request,
}) => {
  const links = async (locale: string, current: string) => {
    const response = await request.post(
      `/tina-island/nav?locale=${locale}&current=${current}`,
      {
        headers: { 'content-type': 'application/x-tina-preview+json' },
        data: '{}',
      }
    );
    expect(response.status()).toBe(200);
    return [...(await response.text()).matchAll(/href="([^"]+)"/g)].map(
      (match) => match[1]
    );
  };
  const zh = await links('zh', '/docs/zh');
  expect(zh.length).toBeGreaterThan(0);
  for (const href of zh) expect(href).toMatch(/^\/docs\/zh/);
  const en = await links('en', '/docs');
  expect(en.length).toBeGreaterThan(0);
  for (const href of en) expect(href).not.toMatch(/^\/docs\/zh/);
});

test('mermaid diagrams survive a live edit', async ({ page }) => {
  await page.goto('/admin/index.html#/~/docs/guides/diagrams');
  await page.getByRole('button', { name: 'Enter Edit Mode' }).click();
  const preview = page.frameLocator('#tina-iframe');
  const diagrams = preview.locator('[data-mermaid-output] svg');
  await expect(diagrams.first()).toBeVisible({ timeout: 30000 });
  const total = await preview.locator('[data-mermaid]').count();
  await expect(diagrams).toHaveCount(total);

  const title = page.locator('input[name="title"]');
  await expect(async () => {
    await preview.locator('h1[data-tina-field]').click();
    await expect(title).toBeFocused({ timeout: 2000 });
  }).toPass();
  // Runs after the page's own observer, so it sees what the browser will paint.
  await preview.locator('body').evaluate((body) => {
    const fewest = () =>
      document.querySelectorAll('[data-mermaid-output] svg').length;
    body.dataset.fewestDiagrams = String(fewest());
    new MutationObserver(() => {
      body.dataset.fewestDiagrams = String(
        Math.min(Number(body.dataset.fewestDiagrams), fewest())
      );
    }).observe(body, { childList: true, subtree: true });
  });
  await title.press('End');
  await title.pressSequentially(' Live');
  await expect(preview.locator('h1[data-tina-field]')).toHaveText(
    'Diagrams Live'
  );
  await expect(diagrams).toHaveCount(total);
  await expect(preview.locator('body')).toHaveAttribute(
    'data-fewest-diagrams',
    String(total)
  );
});

test('click-to-edit selects fields and typing updates the preview', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/admin/index.html#/~/docs/guides/embeds');
  await page.getByRole('button', { name: 'Enter Edit Mode' }).click();
  const preview = page.frameLocator('#tina-iframe');

  const title = page.locator('input[name="title"]');
  await expect(async () => {
    await preview.locator('h1[data-tina-field]').click();
    await expect(title).toBeFocused({ timeout: 2000 });
  }).toPass();
  await title.press('End');
  await title.pressSequentially(' Live');
  await expect(preview.locator('h1[data-tina-field]')).toHaveText(
    'Embeds Live'
  );

  await preview.getByText('Every embed on one page.').click();
  const editor = page.locator('[contenteditable="true"]').first();
  await expect(editor).toBeFocused();
  await page.keyboard.type(' BODYEDIT');
  await expect(preview.getByText('BODYEDIT')).toBeVisible();

  await preview.getByText('A success callout.').click();
  const variant = page.getByRole('combobox', { name: 'Variant' });
  await expect(variant).toBeVisible();
  await expect(preview.locator('.callout-error')).toHaveCount(0);
  await variant.selectOption('error');
  await expect(preview.locator('.callout-error')).toHaveCount(1);

  const tabs = preview.getByRole('tab');
  await expect(async () => {
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true', {
      timeout: 1000,
    });
  }).toPass();
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'false');

  const copy = preview.locator('[data-copy]').first();
  await expect(async () => {
    await copy.click();
    await expect(copy.locator('[data-copy-text]')).toHaveText('Copied', {
      timeout: 1000,
    });
  }).toPass();

  const toggle = preview.locator('[data-copy-toggle]');
  await expect(async () => {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', {
      timeout: 1000,
    });
  }).toPass();
});

// ---------------------------------------------------------------------------
// Custom admin fields (tina/admin-fields). Save tests write to the fixture
// site, so each one restores the files it touches in a `finally`, and they run
// one after another.
// ---------------------------------------------------------------------------

const fixtureRoot = path.join(import.meta.dirname, 'fixtures/site/content');
const adminFieldsDoc = path.join(fixtureRoot, 'docs/guides/admin-fields.mdx');
const settingsFile = path.join(fixtureRoot, 'settings/config.json');
const adminFieldsUrl =
  '/admin/index.html#/collections/edit/docs/guides/admin-fields';
const settingsUrl = '/admin/index.html#/collections/edit/settings/config';
const monacoCdn = /cdn\.jsdelivr\.net\/npm\/monaco-editor/;

/**
 * Writes a file's own bytes back. On CI Tina's watcher sometimes misses a
 * write that lands soon after another, so a second write makes it re-index.
 */
const nudge = (file: string) => fs.writeFileSync(file, fs.readFileSync(file));

/** Runs `body`, then puts the file back exactly as it was. */
const restoring = async (file: string, body: () => Promise<void>) => {
  const original = fs.readFileSync(file);
  try {
    await body();
  } finally {
    fs.writeFileSync(file, original);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    nudge(file);
  }
};

/**
 * Clicks Save and returns the file once Tina has written it. Tina rewrites the
 * file in place, so a read can catch it empty; wait for real content, and for
 * `until` when the caller knows what the save must contain.
 */
const save = async (page: Page, file: string, until?: string) => {
  const before = fs.readFileSync(file, 'utf8');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect
    .poll(
      () => {
        const now = fs.readFileSync(file, 'utf8');
        if (!now || now === before) return false;
        return until ? now.includes(until) : true;
      },
      { timeout: 15000 }
    )
    .toBe(true);
  return fs.readFileSync(file, 'utf8');
};

/** Opens the admin-fields page and one of its embeds from the body field. */
const openEmbed = async (page: Page, embed: string) => {
  // A hash-only navigation would keep the form that is already open
  await page.goto('about:blank');
  await page.goto(adminFieldsUrl);
  await maybeEnterEditMode(page);
  const pill = page.getByText(embed, { exact: true }).last();
  await pill.waitFor();
  await pill.click();
};

/** Edit mode can already be on (Tina remembers it); enter it only if offered. */
const maybeEnterEditMode = (page: Page) =>
  page
    .getByRole('button', { name: 'Enter Edit Mode' })
    .click({ timeout: 3000 })
    .catch(() => {});

const swatches = async (page: Page, theme: string) =>
  page
    .getByRole('radio', { name: new RegExp(`^${theme}`, 'i') })
    .locator('span[title]')
    .evaluateAll((els) =>
      els.map((el) => el.getAttribute('title')?.split(': ')[1]?.toLowerCase())
    );

// One serial group: the save tests share fixture files, and a retry must not
// race another test's restore.
test.describe('custom admin fields', () => {
  test.describe.configure({ mode: 'serial' });

  test.describe('Settings fields', () => {
    test.describe.configure({ mode: 'serial' });

    test('theme cards mark the stored theme, are a keyboard radio group and save the pick', async ({
      page,
    }) => {
      const errors = failOnErrors(page);
      await restoring(settingsFile, async () => {
        await page.goto(settingsUrl);
        await maybeEnterEditMode(page);
        const group = page.getByRole('radiogroup', { name: 'Theme' });
        await expect(group).toBeVisible();
        const radios = group.getByRole('radio');
        await expect(radios).toHaveCount(6);
        await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
        await expect(page.getByText('Current theme:')).toContainText('Default');

        // Swatch 1 is the theme's light-mode --brand-primary in global.css
        const css = fs.readFileSync(
          path.join(import.meta.dirname, '../src/styles/global.css'),
          'utf8'
        );
        for (const theme of [
          'default',
          'tina',
          'blossom',
          'lake',
          'pine',
          'indigo',
        ]) {
          const block =
            theme === 'default'
              ? /:root\s*\{[^}]*?--brand-primary:\s*(#[0-9a-f]{6})/i.exec(css)
              : new RegExp(
                  `\\.theme-${theme}\\s*\\{[^}]*?--brand-primary:\\s*(#[0-9a-f]{6})`,
                  'i'
                ).exec(css);
          const colours = await swatches(page, theme);
          expect(colours[0]).toBe(block?.[1].toLowerCase());
          expect(new Set(colours).size).toBe(3);
        }

        // One Tab stop; arrows move and pick
        await radios.first().focus();
        await page.keyboard.press('ArrowRight');
        await expect(radios.nth(1)).toHaveAttribute('aria-checked', 'true');
        await expect(radios.nth(1)).toBeFocused();
        await expect(radios.first()).toHaveAttribute('tabindex', '-1');
        await page.keyboard.press('ArrowLeft');
        await expect(radios.first()).toHaveAttribute('aria-checked', 'true');
        await radios.nth(3).click();
        await expect(radios.nth(3)).toHaveAttribute('aria-checked', 'true');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowUp');
        await expect(radios.nth(3)).toHaveAttribute('aria-checked', 'true');
        await radios.nth(4).focus();
        await page.keyboard.press('Space');
        await expect(radios.nth(4)).toHaveAttribute('aria-checked', 'true');

        const saved = JSON.parse(await save(page, settingsFile));
        expect(saved.selectedTheme).toBe('pine');
      });
      expect(errors).toEqual([]);
    });

    test('an empty theme shows default and writes nothing; an unknown theme marks no card and is kept', async ({
      page,
    }) => {
      const errors = failOnErrors(page);
      await restoring(settingsFile, async () => {
        const config = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));

        // Tina re-indexes the file a moment after it changes, so reload until
        // the form shows it.
        const showsTheme = (text: string) =>
          expect(async () => {
            nudge(settingsFile);
            await page.goto('about:blank');
            await page.goto(settingsUrl);
            await maybeEnterEditMode(page);
            await expect(page.getByText('Current theme:')).toContainText(text, {
              timeout: 4000,
            });
          }).toPass({ timeout: 30000 });
        const radios = page
          .getByRole('radiogroup', { name: 'Theme' })
          .getByRole('radio');

        delete config.selectedTheme;
        fs.writeFileSync(settingsFile, JSON.stringify(config, null, 2));
        await showsTheme('Default');
        await expect(radios.first()).toHaveAttribute('aria-checked', 'true');

        config.selectedTheme = 'custom';
        fs.writeFileSync(settingsFile, JSON.stringify(config, null, 2));
        await showsTheme('custom');
        // Reloading mid-request makes Tina's version check fail; ignore that noise.
        errors.length = 0;
        for (const radio of await radios.all()) {
          await expect(radio).toHaveAttribute('aria-checked', 'false');
        }
        await expect(radios.first()).toHaveAttribute('tabindex', '0');

        // Editing something else keeps the unknown value
        await page.locator('input[name="title"]').fill('Fixture Docs 2');
        const saved = JSON.parse(await save(page, settingsFile));
        expect(saved.selectedTheme).toBe('custom');
      });
      expect(errors).toEqual([]);
    });

    test('redirect rows show source, destination and state, and save the same shape', async ({
      page,
    }) => {
      const errors = failOnErrors(page);
      await restoring(settingsFile, async () => {
        await page.goto(settingsUrl);
        await maybeEnterEditMode(page);
        await expect(page.getByText('home').first()).toBeVisible();
        await expect(
          page.getByText('permanent', { exact: true })
        ).toBeVisible();
        await expect(
          page.getByText('temporary', { exact: true })
        ).toBeVisible();
        await expect(page.getByText('docs/start')).toBeVisible();

        // A new row starts as "Add Redirect" until both paths are set
        // Tina's add button has no accessible name; it sits beside the label
        await page
          .getByText('Redirect edits take effect')
          .locator('xpath=../..')
          .getByRole('button')
          .click();
        const newRow = page.getByRole('button', { name: 'Add Redirect' });
        await expect(newRow).toBeVisible();
        await newRow.click();
        await page.locator('input[name$=".source"]').fill('/old');
        await page.locator('input[name$=".destination"]').fill('/docs/new');
        await page.getByRole('button', { name: 'config' }).click();
        await expect(page.getByText('old', { exact: true })).toBeVisible();
        await expect(page.getByText('docs/new')).toBeVisible();

        const saved = JSON.parse(await save(page, settingsFile));
        expect(saved.redirects.at(-1)).toMatchObject({
          source: '/old',
          destination: '/docs/new',
        });
        expect(Object.keys(saved.redirects.at(-1)).sort()).toEqual(
          ['destination', 'permanent', 'source'].filter(
            (key) => key in saved.redirects.at(-1)
          )
        );
      });
      expect(errors).toEqual([]);
    });

    test('the form fits at 390px', async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        baseURL: test.info().project.use.baseURL,
      });
      const page = await context.newPage();
      const errors = failOnErrors(page);
      const longSource = '/docs/some-extremely-long-source-path-with-no-spaces';
      const longDestination = '/docs/another-extremely-long-destination-path';
      await restoring(settingsFile, async () => {
        const config = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
        config.redirects.push({
          source: longSource,
          destination: longDestination,
          permanent: true,
        });
        fs.writeFileSync(settingsFile, JSON.stringify(config, null, 2));
        await page.goto(settingsUrl);
        await maybeEnterEditMode(page);
        await expect(
          page.getByRole('radiogroup', { name: 'Theme' })
        ).toBeVisible();
        const overflow = await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth
        );
        expect(overflow).toBeLessThanOrEqual(0);
        // The redirect source stays readable next to a long destination
        const sourceBox = await page
          .getByText('docs/start', { exact: true })
          .boundingBox();
        expect(sourceBox?.width).toBeGreaterThan(60);
        // With both paths long, neither collapses to a letter
        for (const path of [longSource, longDestination]) {
          const box = await page
            .getByText(path.slice(1), { exact: true })
            .boundingBox();
          expect(box?.width, path).toBeGreaterThan(60);
        }
        const group = page.getByRole('radiogroup', { name: 'Theme' });
        const boxes = await group
          .getByRole('radio')
          .evaluateAll((els) =>
            els.map((el) => Math.round(el.getBoundingClientRect().left))
          );
        expect(new Set(boxes).size).toBe(1); // one column
      });
      expect(errors).toEqual([]);
      await context.close();
    });
  });

  test.describe('SEO counters', () => {
    test.describe.configure({ mode: 'serial' });

    const seoTitle = (page: Page) => page.locator('input[name="seo.title"]');
    const seoDescription = (page: Page) =>
      page.locator('textarea[name="seo.description"]');

    const openSeo = async (page: Page, url: string) => {
      await page.goto(url);
      await maybeEnterEditMode(page);
      await page.getByText('SEO Values', { exact: true }).first().click();
    };

    for (const [collection, url] of [
      ['docs', adminFieldsUrl],
      ['docsZh', '/admin/index.html#/collections/edit/docsZh/guides/embeds'],
    ] as const) {
      test(`${collection}: title and description count up and turn red past the limit`, async ({
        page,
      }) => {
        const errors = failOnErrors(page);
        await openSeo(page, url);
        // An empty SEO object is 0/70 and 0/150 without an error
        await expect(page.getByText('0/70')).toBeVisible();
        await expect(page.getByText('0/150')).toBeVisible();

        await seoTitle(page).fill('a'.repeat(70));
        const titleCount = page.getByText('70/70');
        await expect(titleCount).toHaveClass(/text-gray-500/);
        await seoTitle(page).fill('a'.repeat(71));
        await expect(page.getByText('71/70')).toHaveClass(/text-red-500/);
        await expect(
          page.getByText('Title should be 70 characters or less')
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: 'Save', exact: true })
        ).toBeDisabled();

        await seoDescription(page).fill('b'.repeat(151));
        await expect(page.getByText('151/150')).toHaveClass(/text-red-500/);
        await seoDescription(page).fill('b'.repeat(150));
        await expect(page.getByText('150/150')).toHaveClass(/text-gray-500/);
        expect(errors).toEqual([]);
      });
    }

    test('a description over 150 characters still saves', async ({ page }) => {
      const errors = failOnErrors(page);
      await restoring(adminFieldsDoc, async () => {
        await openSeo(page, adminFieldsUrl);
        await seoDescription(page).fill('d'.repeat(160));
        await expect(page.getByText('160/150')).toHaveClass(/text-red-500/);
        const saved = await save(page, adminFieldsDoc);
        expect(saved).toContain('d'.repeat(160));
      });
      expect(errors).toEqual([]);
    });
  });

  test('forms without a code field never request Monaco', async ({ page }) => {
    const errors = failOnErrors(page);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (monacoCdn.test(request.url())) requests.push(request.url());
    });
    for (const url of [
      settingsUrl,
      enNav,
      '/admin/index.html#/collections/edit/docs/guides/deploying',
    ]) {
      await page.goto(url);
      await maybeEnterEditMode(page);
      await expect(page.locator('form, [data-test]').first()).toBeAttached();
      await page.waitForLoadState('networkidle');
    }
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test.describe('code fields', () => {
    test.describe.configure({ mode: 'serial' });

    const spaced = 'const a = 1;';
    const stored = (text: string) => text.replaceAll(' ', '�');

    test('without the CDN a textarea shows real spaces and saving still works', async ({
      page,
    }) => {
      const aborted: string[] = [];
      const errors: string[] = [];
      // Allowed noise: failed requests for the aborted CDN, and the loader's
      // one unhandled rejection (shared `loader.init()` call, library behaviour).
      let pageErrors = 0;
      page.on('pageerror', () => {
        pageErrors += 1;
      });
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        if (monacoCdn.test(message.location().url)) return;
        errors.push(message.text());
      });
      await page.route(monacoCdn, (route) => {
        aborted.push(route.request().url());
        return route.abort();
      });
      await restoring(adminFieldsDoc, async () => {
        await page.goto(adminFieldsUrl);
        await maybeEnterEditMode(page);
        await page
          .getByText('Code Accordion (Recipe)', { exact: true })
          .last()
          .waitFor();
        expect(aborted).toEqual([]); // nothing before a code field is on screen
        await page
          .getByText('Code Accordion (Recipe)', { exact: true })
          .last()
          .click();

        const code = page.getByRole('textbox', { name: 'Code' });
        await expect(code).toBeVisible({ timeout: 15000 });
        expect(aborted.length).toBeGreaterThan(0);
        await expect(code).toHaveValue('const a = 1;\nconst b = 2;');
        await expect(code).toHaveAttribute('autocapitalize', 'off');
        await expect(code).toHaveAttribute('spellcheck', 'false');

        await code.click();
        await code.press('Control+End');
        await code.pressSequentially('\nconst c = 3;');
        const file = await save(page, adminFieldsDoc);
        expect(file).toContain(stored('const a = 1;'));
        expect(file).toContain(stored('const c = 3;'));
        expect(file).not.toContain('const a = 1;');
      });
      expect(errors).toEqual([]);
      expect(pageErrors).toBe(1);
    });

    test('Monaco loads from the CDN, shows spaces, and saves U+FFFD', async ({
      page,
      request,
    }) => {
      const errors = failOnErrors(page);
      const loaders: string[] = [];
      page.on('request', (r) => {
        if (/monaco-editor@[^/]+\/min\/vs\/loader\.js/.test(r.url())) {
          loaders.push(r.url());
        }
      });
      await restoring(adminFieldsDoc, async () => {
        await page.goto(adminFieldsUrl);
        await maybeEnterEditMode(page);
        await page
          .getByText('Code Accordion (Recipe)', { exact: true })
          .last()
          .click();

        const editor = page.locator('.monaco-editor').first();
        await expect(editor).toBeVisible({ timeout: 30000 });
        await expect(editor).toContainText('const a = 1;');
        await expect(page.getByText('�')).toHaveCount(0);

        await editor.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type('\nconst d = 4;');
        await expect(editor).toContainText('const d = 4;');
        const file = await save(page, adminFieldsDoc, stored('const d = 4;'));
        expect(file).toContain(stored('const d = 4;'));
        expect(loaders).toHaveLength(1);

        // The public page decodes it back to normal spaces
        await expect(async () => {
          const html = await (
            await request.get('/docs/guides/admin-fields')
          ).text();
          const text = html.replace(/<[^>]+>/g, '').replaceAll('&#x20;', ' ');
          expect(text).toContain('const d = 4;');
          expect(text).not.toContain('�');
        }).toPass({ timeout: 30000 });
      });
      expect(errors).toEqual([]);
    });

    test('raw MDX mode and a code field in one session load Monaco once', async ({
      page,
    }) => {
      const errors = failOnErrors(page);
      const loaders: string[] = [];
      page.on('request', (r) => {
        if (/monaco-editor@[^/]+\/min\/vs\/loader\.js/.test(r.url())) {
          loaders.push(r.url());
        }
      });
      // Raw mode on a page without embeds (Tina cannot open the fixture's
      // accordion in raw mode), then a code field, in the same page session.
      await page.goto(
        '/admin/index.html#/collections/edit/docs/guides/deploying'
      );
      await maybeEnterEditMode(page);
      // The toolbar shows once the body editor has focus
      await page.locator('[contenteditable="true"]').first().click();
      await page.getByTestId('markdown-button').click();
      await expect(page.locator('.monaco-editor').first()).toBeVisible({
        timeout: 30000,
      });
      // Back to the visual editor, then a code field
      await page.goto(adminFieldsUrl);
      await page
        .getByText('Code Accordion (Recipe)', { exact: true })
        .last()
        .click();
      await expect(page.locator('.monaco-editor').first()).toBeVisible({
        timeout: 30000,
      });
      expect(loaders).toHaveLength(1);
      expect(errors).toEqual([]);
    });

    test('on a touch device the field is a textarea and Monaco is never requested', async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        baseURL: test.info().project.use.baseURL,
      });
      const page = await context.newPage();
      const errors = failOnErrors(page);
      const requests: string[] = [];
      page.on('request', (r) => {
        if (monacoCdn.test(r.url())) requests.push(r.url());
      });
      await restoring(adminFieldsDoc, async () => {
        await page.goto(adminFieldsUrl);
        await maybeEnterEditMode(page);
        await page
          .getByText('Code Accordion (Recipe)', { exact: true })
          .last()
          .click();
        const code = page.getByRole('textbox', { name: 'Code' });
        await expect(code).toBeVisible();
        await expect(code).toHaveAttribute('autocapitalize', 'off');
        await expect(code).toHaveAttribute('spellcheck', 'false');
        await code.fill(spaced);
        const file = await save(page, adminFieldsDoc, stored(spaced));
        expect(file).toContain(stored(spaced));
        expect(requests).toEqual([]);
      });
      expect(errors).toEqual([]);
      await context.close();
    });

    test('each Code Tabs tab keeps its own code after add, remove and save', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (
          message.type() === 'error' &&
          !monacoCdn.test(message.location().url)
        )
          errors.push(message.text());
      });
      // Fast textarea path: no CDN
      await page.route(monacoCdn, (route) => route.abort());
      await restoring(adminFieldsDoc, async () => {
        await openEmbed(page, 'Code Tabs');
        await page.getByRole('button', { name: /^Second/ }).click();
        await page
          .getByRole('textbox', { name: 'Content' })
          .fill('const second = 22;');
        await page.getByRole('button', { name: 'Code Tabs' }).click();

        await page
          .getByText('Tabs', { exact: true })
          .locator('xpath=../..')
          .getByRole('button')
          .first()
          .click();
        await page.getByRole('button', { name: /^Tab$/ }).click();
        await page.locator('input[name$=".name"]').fill('Third');
        await page
          .getByRole('textbox', { name: 'Content' })
          .fill('const third = 3;');
        await page.getByRole('button', { name: 'Code Tabs' }).click();

        // Remove the first tab
        await page
          .getByRole('button', { name: /^First/ })
          .getByRole('button')
          .last()
          .click();
        const file = await save(page, adminFieldsDoc);
        expect(file).not.toContain('First');
        expect(file).toContain(`name: "Second"`);
        expect(file).toContain(stored('const second = 22;'));
        expect(file).toContain(`name: "Third"`);
        expect(file).toContain(stored('const third = 3;'));
        expect(file.indexOf(stored('const second = 22;'))).toBeLessThan(
          file.indexOf(stored('const third = 3;'))
        );
      });
      expect(errors).toEqual([]);
    });
  });

  // --- Images ---------------------------------------------------------------

  /** A valid PNG of the given size, built in memory. */
  const makePng = (width: number, height: number) => {
    const chunk = (type: string, data: Buffer) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(zlib.crc32(body), body.length + 4);
      return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8; // bit depth
    header[9] = 2; // RGB
    const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 200)]);
    const pixels = zlib.deflateSync(Buffer.concat(Array(height).fill(row)));
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', pixels),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  };

  const uploadsDir = path.join(import.meta.dirname, '../public/uploads');

  /**
   * Uploads `body` through Tina's media manager and picks it for the image
   * field currently on screen (`which` picks among several image fields).
   * Returns the stored `src`. The caller deletes the file from public/uploads.
   */
  const pickUpload = async (
    page: Page,
    name: string,
    mimeType: string,
    body: Buffer,
    which = 0
  ) => {
    await page.locator('img').nth(which).click();
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name, mimeType, buffer: body });
    // Astro's dev server notices a new public file a moment after Tina writes
    // it; picking before then would decode a 404.
    await expect
      .poll(async () => (await page.request.get(`/uploads/${name}`)).status())
      .toBe(200);
    await page.getByRole('button', { name: 'Refresh' }).click();
    const card = page.getByText(name, { exact: true }).first();
    await card.click();
    await page.getByRole('button', { name: 'Insert' }).click();
    return `/uploads/${name}`;
  };

  // The media manager's thumbnail can request a new upload before Astro serves it.
  const uploadNoise = /\/uploads\/admin-fields-/;

  const unique = (ext: string) =>
    `admin-fields-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;

  const removeUploads = (...names: string[]) => {
    for (const name of names)
      fs.rmSync(path.join(uploadsDir, name), { force: true });
  };

  test('a raster image records its size and keeps the alt text', async ({
    page,
  }) => {
    const errors = failOnErrors(page, uploadNoise);
    const name = unique('png');
    try {
      await restoring(adminFieldsDoc, async () => {
        await openEmbed(page, 'Image');
        await pickUpload(page, name, 'image/png', makePng(3, 2));
        await expect(page.getByText(/Dimensions:\s*3 × 2px/)).toBeVisible();
        // The label shows once
        await expect(
          page.locator('label').filter({ hasText: /^Image$/ })
        ).toHaveCount(1);

        const file = await save(page, adminFieldsDoc);
        expect(file).toMatch(
          new RegExp(
            `src: "/uploads/${name}",\\s*width: 3,\\s*height: 2,\\s*alt: "Fixture image"`
          )
        );

        // Editing the alt text alone leaves src and size alone
        await page.getByLabel('Alt Text').fill('New alt');
        const edited = await save(page, adminFieldsDoc);
        expect(edited).toMatch(
          new RegExp(
            `src: "/uploads/${name}",\\s*width: 3,\\s*height: 2,\\s*alt: "New alt"`
          )
        );
      });
    } finally {
      removeUploads(name);
    }
    expect(errors).toEqual([]);
  });

  test('clearing an image clears its size and keeps the alt text', async ({
    page,
  }) => {
    const errors = failOnErrors(page, uploadNoise);
    const name = unique('png');
    try {
      await restoring(adminFieldsDoc, async () => {
        await openEmbed(page, 'Image');
        await pickUpload(page, name, 'image/png', makePng(3, 2));
        await expect(page.getByText(/Dimensions:\s*3 × 2px/)).toBeVisible();
        // Tina's clear button is an unnamed icon button beside the preview
        await page
          .locator('img')
          .first()
          .locator('xpath=ancestor::button/following-sibling::button')
          .click();
        await expect(page.getByText('Dimensions:')).toHaveCount(0);
        await expect(page.getByLabel('Alt Text')).toHaveValue('Fixture image');
        const file = await save(page, adminFieldsDoc);
        expect(file).toMatch(/image=\{\{[^}]*alt: "Fixture image"/);
        expect(file).not.toMatch(/image=\{\{[^}]*width/);
      });
    } finally {
      removeUploads(name);
    }
    expect(errors).toEqual([]);
  });

  test('an SVG and a corrupt PNG store src without a size', async ({
    page,
  }) => {
    const errors = failOnErrors(page, uploadNoise);
    const svg = unique('svg');
    const corrupt = unique('png');
    try {
      await restoring(adminFieldsDoc, async () => {
        for (const [name, mime, body] of [
          [
            svg,
            'image/svg+xml',
            Buffer.from(
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5"><rect width="10" height="5"/></svg>'
            ),
          ],
          [corrupt, 'image/png', Buffer.from('this is not a png')],
        ] as const) {
          await openEmbed(page, 'Image');
          await pickUpload(page, name, mime, body);
          await expect(page.getByLabel('Alt Text')).toHaveValue(
            'Fixture image'
          );
          await expect(page.getByText('Dimensions:')).toHaveCount(0);
          const file = await save(page, adminFieldsDoc);
          expect(file).toMatch(
            new RegExp(`src: "/uploads/${name}",\\s*alt: "Fixture image"`)
          );
          expect(file).not.toMatch(/width: 0|height: 0/);
        }
      });
    } finally {
      removeUploads(svg, corrupt);
    }
    expect(errors).toEqual([]);
  });

  test('the Accordion image and each Accordion Block item image keep their own size', async ({
    page,
    request,
  }) => {
    const errors = failOnErrors(page, uploadNoise);
    const a = unique('png');
    const b = unique('png');
    const c = unique('png');
    try {
      await restoring(adminFieldsDoc, async () => {
        // Accordion: an object inside an embed
        await openEmbed(page, 'Accordion');
        await pickUpload(page, a, 'image/png', makePng(3, 2));
        await expect(page.getByText(/Dimensions:\s*3 × 2px/)).toBeVisible();
        await save(page, adminFieldsDoc);

        // Accordion Block: an object inside a list item inside an embed
        await openEmbed(page, 'Accordion Block');
        await page.getByRole('button', { name: /^One/ }).click();
        await pickUpload(page, b, 'image/png', makePng(5, 4));
        await expect(page.getByText(/Dimensions:\s*5 × 4px/)).toBeVisible();
        await page.getByRole('button', { name: 'Accordion Block' }).click();
        await page.getByRole('button', { name: /^Two/ }).click();
        await pickUpload(page, c, 'image/png', makePng(7, 6));
        await expect(page.getByText(/Dimensions:\s*7 × 6px/)).toBeVisible();
        await page.getByRole('button', { name: 'Accordion Block' }).click();
        // Item one still has its own image
        await page.getByRole('button', { name: /^One/ }).click();
        await expect(page.getByText(/Dimensions:\s*5 × 4px/)).toBeVisible();
        await page.getByRole('button', { name: 'Accordion Block' }).click();

        let file = await save(page, adminFieldsDoc);
        const image = (name: string, w: number, h: number, alt: string) =>
          new RegExp(
            `src: "/uploads/${name}",\\s*width: ${w},\\s*height: ${h},\\s*alt: "${alt}"`
          );
        expect(file).toMatch(image(a, 3, 2, 'Accordion image'));
        expect(file).toMatch(image(b, 5, 4, 'Item one'));
        expect(file).toMatch(image(c, 7, 6, 'Item two'));

        // The public page renders each <img> with its size
        await expect(async () => {
          const html = await (
            await request.get('/docs/guides/admin-fields')
          ).text();
          expect(html).toMatch(
            new RegExp(
              `<img[^>]*src="/uploads/${b}"[^>]*width="5"[^>]*height="4"`
            )
          );
          expect(html).toMatch(
            new RegExp(
              `<img[^>]*src="/uploads/${c}"[^>]*width="7"[^>]*height="6"`
            )
          );
        }).toPass({ timeout: 30000 });

        // Removing item two leaves item one unchanged
        await openEmbed(page, 'Accordion Block');
        await page
          .getByRole('button', { name: /^Two/ })
          .getByRole('button')
          .last()
          .click();
        file = await save(page, adminFieldsDoc);
        expect(file).toMatch(image(b, 5, 4, 'Item one'));
        expect(file).not.toContain(c);
      });
    } finally {
      removeUploads(a, b, c);
    }
    expect(errors).toEqual([]);
  });

  // --- File Structure ---------------------------------------------------------

  test('the file tree adds, renames, moves and deletes entries', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await restoring(adminFieldsDoc, async () => {
      await openEmbed(page, 'File Structure');
      await expect(page.getByText('3 items total')).toBeVisible();

      // Add a root folder, rename inline with Enter
      await page.getByRole('button', { name: 'Add Folder' }).first().click();
      const rename = page.getByRole('textbox', { name: /rename/i });
      await rename.fill('docs');
      await rename.press('Enter');
      await expect(page.getByText('4 items total')).toBeVisible();
      // Keyboard focus returns to the renamed entry
      await expect(
        page.getByRole('button', { name: 'Rename docs' })
      ).toBeFocused();

      // Escape cancels a rename
      await page.getByText('README.md', { exact: true }).click();
      const again = page.getByRole('textbox', { name: /rename/i });
      await again.fill('nope.md');
      await again.press('Escape');
      await expect(page.getByText('README.md', { exact: true })).toBeVisible();
      await expect(page.getByText('nope.md')).toHaveCount(0);

      // Drag a file into the new folder
      await page
        .getByText('README.md', { exact: true })
        .dragTo(page.getByText('docs', { exact: true }));
      // Drag the folder onto itself does nothing
      await page
        .getByText('docs', { exact: true })
        .dragTo(page.getByText('docs', { exact: true }));

      let file = await save(page, adminFieldsDoc);
      expect(file).toMatch(/name: "docs",\s*type: "folder",\s*parentId: null/);
      const docsId = /id: "([^"]+)",\s*name: "docs"/.exec(file)?.[1];
      expect(docsId).toBeTruthy();
      expect(file).toMatch(
        new RegExp(
          `name: "README.md",\\s*type: "file",\\s*parentId: "${docsId}"`
        )
      );

      // Deleting a folder deletes what is inside it
      await page.getByRole('button', { name: /delete docs/i }).click();
      file = await save(page, adminFieldsDoc);
      expect(file).not.toContain('README.md');
      expect(file).not.toContain('name: "docs"');
      expect(file).toContain('name: "src"');
    });
    expect(errors).toEqual([]);
  });

  test('an entry whose parent is missing shows at the root and can be deleted', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await restoring(adminFieldsDoc, async () => {
      fs.writeFileSync(
        adminFieldsDoc,
        fs
          .readFileSync(adminFieldsDoc, 'utf8')
          .replace(
            '{ id: "3", name: "README.md", type: "file", parentId: null }',
            '{ id: "3", name: "README.md", type: "file", parentId: "gone" }'
          )
      );
      await expect(async () => {
        await page.goto('about:blank');
        await openEmbed(page, 'File Structure');
        await expect(page.getByText('missing parent')).toBeVisible({
          timeout: 4000,
        });
      }).toPass({ timeout: 30000 });
      errors.length = 0;
      await page.getByRole('button', { name: /delete README.md/i }).click();
      const file = await save(page, adminFieldsDoc);
      expect(file).not.toContain('README.md');
    });
    expect(errors).toEqual([]);
  });

  test('an emptied code field stores an empty string, not U+FFFD', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error' && !monacoCdn.test(m.location().url))
        errors.push(m.text());
    });
    await page.route(monacoCdn, (route) => route.abort());
    await restoring(adminFieldsDoc, async () => {
      await openEmbed(page, 'Code Accordion (Recipe)');
      await page.getByRole('textbox', { name: 'Code' }).fill('');
      const file = await save(page, adminFieldsDoc);
      const recipe = /<recipe[\s\S]*?\n\/>/.exec(file)?.[0] ?? '';
      expect(recipe).not.toContain('const');
      expect(recipe).not.toContain('\uFFFD');
      // Empty is stored as an empty string
      expect(recipe).toMatch(/code=\{?""\}?/);
    });
    expect(errors).toEqual([]);
  });

  test('a folder cannot be dropped onto its own descendant', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await restoring(adminFieldsDoc, async () => {
      await openEmbed(page, 'File Structure');
      await page.getByRole('button', { name: 'Add folder to src' }).click();
      const rename = page.getByRole('textbox', { name: /rename/i });
      await rename.fill('inner');
      await rename.press('Enter');
      await expect(page.getByText('inner', { exact: true })).toBeVisible();
      await page
        .getByText('src', { exact: true })
        .dragTo(page.getByText('inner', { exact: true }));
      const file = await save(page, adminFieldsDoc);
      const srcId = /id: "([^"]+)",\s*name: "src"/.exec(file)?.[1];
      expect(file).toMatch(/name: "src",\s*type: "folder",\s*parentId: null/);
      expect(file).toMatch(
        new RegExp(`name: "inner",\\s*type: "folder",\\s*parentId: "${srcId}"`)
      );
    });
    expect(errors).toEqual([]);
  });

  test('the image field and a deep file tree fit at 390px', async ({
    browser,
  }) => {
    test.setTimeout(240000);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      baseURL: test.info().project.use.baseURL,
    });
    const page = await context.newPage();
    const errors = failOnErrors(page);
    const overflow = (p: Page) =>
      p.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
    // Ten nested folders: a deep tree scrolls inside its box, and every name
    // stays wide enough to read and to click for a rename.
    const deepTree = async (p: Page, url: string) => {
      await restoring(adminFieldsDoc, async () => {
        const deep = Array.from(
          { length: 10 },
          (_, i) =>
            `{ id: "d${i}", name: "folder-${i}", type: "folder", parentId: ${i ? `"d${i - 1}"` : 'null'} }`
        ).join(',\n    ');
        fs.writeFileSync(
          adminFieldsDoc,
          fs
            .readFileSync(adminFieldsDoc, 'utf8')
            .replace(
              /fileStructure=\{\[[\s\S]*?\]\}/,
              `fileStructure={[\n    ${deep}\n  ]}`
            )
        );
        await expect(async () => {
          await p.goto('about:blank');
          await p.goto(url);
          await maybeEnterEditMode(p);
          const pill = p.getByText('File Structure', { exact: true }).last();
          await pill.waitFor({ timeout: 20000 });
          await pill.click();
          await expect(p.getByText('10 items total')).toBeVisible({
            timeout: 4000,
          });
        }).toPass({ timeout: 90000 });
        errors.length = 0;
        for (let i = 0; i < 9; i++) {
          await p
            .getByRole('button', { name: /expand/i })
            .first()
            .click();
        }
        for (let i = 0; i < 10; i++) {
          const box = await p
            .getByRole('button', { name: `Rename folder-${i}`, exact: true })
            .boundingBox();
          expect(box?.width ?? 0, `folder-${i} name width`).toBeGreaterThan(40);
        }
        expect(await overflow(p)).toBeLessThanOrEqual(0);
        // The rename input on the deepest folder stays wide enough to type in
        await p
          .getByRole('button', { name: 'Rename folder-9', exact: true })
          .click();
        const input = p.getByRole('textbox', { name: 'Rename folder-9' });
        await expect(input).toBeVisible();
        expect((await input.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(
          120
        );
        expect(await overflow(p)).toBeLessThanOrEqual(0);
        await input.press('Escape');
      });
    };
    await deepTree(page, adminFieldsUrl);
    // The desktop visual editor and the same page on a touch phone
    const wide = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      baseURL: test.info().project.use.baseURL,
    });
    const widePage = await wide.newPage();
    const wideErrors = failOnErrors(widePage);
    await deepTree(widePage, '/admin/index.html#/~/docs/guides/admin-fields');
    expect(wideErrors).toEqual([]);
    await wide.close();
    const touch = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      baseURL: test.info().project.use.baseURL,
    });
    const touchPage = await touch.newPage();
    const touchErrors = failOnErrors(touchPage);
    await deepTree(touchPage, adminFieldsUrl);
    expect(touchErrors).toEqual([]);
    await touch.close();
    // A very long name truncates instead of pushing the row's buttons away
    await restoring(adminFieldsDoc, async () => {
      await openEmbed(page, 'File Structure');
      await page.getByRole('button', { name: 'Add folder at root' }).click();
      const rename = page.getByRole('textbox', { name: /rename/i });
      await rename.fill('n'.repeat(80));
      await rename.press('Enter');
      await expect(
        page.getByRole('button', { name: /^Delete n+/ })
      ).toBeInViewport({ ratio: 1 });
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
    await openEmbed(page, 'Image');
    await expect(page.getByLabel('Alt Text')).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
    await context.close();
  });
});
