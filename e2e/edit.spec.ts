import {
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  type Locator,
  type Page,
  type Request,
  expect,
  test,
} from '@playwright/test';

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

/** From a docs page in the editor, opens the nav form and types a new title for the first tab. */
const editFirstTabTitle = async (page: Page, title: string) => {
  const tabTitle = page.locator('input[name="tabs.0.title"]');
  await expect(async () => {
    await page.getByText('Referenced Files').click({ timeout: 2000 });
    await page.getByText('docs-navigation-bar').click({ timeout: 2000 });
    await page
      .getByText('Docs Tab', { exact: true })
      .first()
      .click({ timeout: 2000 });
    await expect(tabTitle).toBeVisible({ timeout: 2000 });
  }).toPass();
  await tabTitle.fill(title);
};

/** Opens a navigation form and its first page picker; returns the picker's groups, option paths and titles. */
const pickerOptions = async (page: Page, url: string) => {
  await page.goto(url);
  await enterEditMode(page);
  await page.getByText('Docs Tab', { exact: true }).first().click();
  await page.getByText(/^🗂️/).first().click();
  await page.getByText(/^🔗/).first().click();
  await page.locator('[role=combobox]').first().click();
  const groups = await page.locator('[cmdk-group-heading]').allTextContents();
  const options = await page
    .locator('[cmdk-item] [data-doc-path]')
    .allTextContents();
  const titles = await page
    .locator('[cmdk-item] [data-doc-title]')
    .allTextContents();
  return { groups, options, titles };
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
  const { groups, options, titles } = await pickerOptions(page, enNav);
  expect(groups).toEqual(['docs']);
  expect(options.length).toBeGreaterThan(0);
  for (const option of options) expect(option).toMatch(/^content\/docs\//);
  // Each option leads with the page title, not its file path
  expect(titles).toHaveLength(options.length);
  expect(titles).toContain('Installation');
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

test('a newly inserted Callout starts with body text', async ({ page }) => {
  await page.goto('/admin/index.html#/collections/edit/docs/guides/search');
  await maybeEnterEditMode(page);
  const paragraph = page.getByText(
    "Results are filtered to the page's locale."
  );
  await paragraph.click();
  await page.keyboard.press('End');
  await page.getByText('Embed', { exact: true }).first().click();
  await page.getByText('Callout', { exact: true }).last().click();
  const inserted = page
    .locator('[contenteditable="true"]')
    .first()
    .getByText('Callout', { exact: true })
    .last();
  await inserted.click();
  await expect(page.getByRole('combobox', { name: 'Variant' })).toHaveValue(
    'warning'
  );
  await expect(page.locator('[contenteditable="true"]').first()).toHaveText(
    'This is a callout'
  );
});

test('the header island returns the header, with only same-locale alternates', async ({
  request,
}) => {
  const alternates = JSON.stringify({
    zh: '/docs/zh/guides/embeds',
    en: '//evil.example',
    xx: '/docs/xx',
  });
  const response = await request.post(
    `/tina-island/header?locale=en&current=/docs/guides/embeds&siteTitle=Fixture&alternates=${encodeURIComponent(alternates)}`,
    {
      headers: { 'content-type': 'application/x-tina-preview+json' },
      data: '{}',
    }
  );
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('<header');
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  expect(hrefs).toContain('/docs/zh/guides/embeds');
  for (const href of hrefs) {
    expect(href).not.toContain('evil.example');
    expect(href).not.toBe('/docs/xx');
  }
});

test('editing the navigation updates the header tabs and CTA in the preview', async ({
  page,
}) => {
  const errors = failOnErrors(page);
  // Wide enough that the preview shows the desktop header tabs
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto('/admin/index.html#/~/docs/guides/embeds');
  await enterEditMode(page);
  const preview = page.frameLocator('#tina-iframe');
  const tabs = preview.locator('header nav[aria-label="Sections"] a');
  await expect(tabs.first()).toHaveText('Docs', { timeout: 30000 });

  await editFirstTabTitle(page, 'Edited Tab');
  await expect(tabs.first()).toHaveText('Edited Tab');

  await page.getByRole('button', { name: 'docs-navigation-bar' }).click();
  await page.getByText('CTA Buttons', { exact: true }).click();
  await page.getByText('Button 1', { exact: true }).click();
  await page.locator('input[name="ctaButtons.button1.label"]').fill('New CTA');
  await expect(preview.locator('header a[target="_blank"]').first()).toHaveText(
    'New CTA'
  );

  // The header controls still work once the island HTML has been replaced
  await preview.locator('header [data-search-open]').click();
  await expect(preview.locator('[data-search-dialog]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every header control still works after a live edit swaps the header', async ({
  page,
}) => {
  const errors = failOnErrors(page);
  // Wide enough for the desktop header: tabs, theme toggle, search hint
  await page.setViewportSize({ width: 1800, height: 900 });
  await page.goto('/admin/index.html#/~/docs/guides/embeds');
  await enterEditMode(page);
  const preview = page.frameLocator('#tina-iframe');
  const header = preview.locator('header');
  await expect(
    header.locator('nav[aria-label="Sections"] a').first()
  ).toHaveText('Docs', { timeout: 30000 });
  await editFirstTabTitle(page, 'Swapped Tab');
  await expect(
    header.locator('nav[aria-label="Sections"] a').first()
  ).toHaveText('Swapped Tab');

  // Theme toggle flips the theme, both ways
  const isDark = () =>
    preview.locator('html').evaluate((el) => el.classList.contains('dark'));
  const dark = await isDark();
  const toggle = header.locator('[data-theme-toggle]');
  await toggle.click();
  await expect.poll(isDark).toBe(!dark);
  await toggle.click();
  await expect.poll(isDark).toBe(dark);

  // The shortcut hint is relabelled for this (non-Apple) browser after the swap
  await expect(header.locator('[data-search-hint]')).toHaveText('Ctrl + K');

  // Search opens and closes
  const dialog = preview.locator('[data-search-dialog]');
  await header.locator('[data-search-open]').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Narrow enough that the preview shows the mobile header (below lg)
  await page.setViewportSize({ width: 1280, height: 900 });

  // Kebab opens, and closes on a click outside it
  const kebabPanel = header.locator('[data-kebab-panel]');
  await header.locator('[data-kebab-toggle]').click();
  await expect(kebabPanel).toBeVisible();
  await preview.locator('main').click({ position: { x: 5, y: 5 } });
  await expect(kebabPanel).toBeHidden();

  // Mobile menu opens; the tab picker switches tabs and closes; the menu closes
  // The menu's own box has no size (its panel is fixed), so check what it shows
  const mobileNav = preview.locator('#mobile-nav');
  const closeMenu = mobileNav.getByRole('button', { name: 'Close navigation' });
  await header.locator('[data-mobile-nav-open]').click();
  await expect(closeMenu).toBeVisible();
  const pickerLabel = mobileNav.locator('[data-tab-picker-label]');
  const pickerList = mobileNav.locator('[data-tab-picker-list]');
  await expect(pickerLabel).toHaveText('Template');
  await mobileNav.locator('[data-tab-picker-toggle]').click();
  await expect(pickerList).toBeVisible();
  await pickerList.locator('[data-tab-option="0"]').click();
  await expect(pickerList).toBeHidden();
  await expect(pickerLabel).toHaveText('Swapped Tab');
  await expect(mobileNav.locator('[data-tab-nav="0"]')).toBeVisible();
  await expect(mobileNav.locator('[data-tab-nav="1"]')).toBeHidden();
  await closeMenu.click();
  await expect(closeMenu).toBeHidden();
  await expect(mobileNav.locator('[data-tab-nav="0"]')).toBeHidden();
  expect(errors).toEqual([]);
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

test('a page without previous or next opens with nothing to save', async ({
  page,
}) => {
  await page.goto('/admin/index.html#/~/docs/guides/search');
  await page.getByRole('button', { name: 'Enter Edit Mode' }).click();
  const preview = page.frameLocator('#tina-iframe');
  const title = page.locator('input[name="title"]');
  await expect(async () => {
    await preview.locator('h1[data-tina-field]').click();
    await expect(title).toBeFocused({ timeout: 2000 });
  }).toPass();
  // The reference pickers are what used to mark the form as changed
  await expect(page.getByText('Previous page')).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(2);
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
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

test('clicking each embed opens a form you can type in', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/admin/index.html#/~/docs/guides/embeds');
  await page.getByRole('button', { name: 'Enter Edit Mode' }).click();
  const preview = page.frameLocator('#tina-iframe');
  const title = page.locator('input[name="title"]');
  const backToDoc = () =>
    expect(async () => {
      await preview.locator('h1[data-tina-field]').click();
      await expect(title).toBeFocused({ timeout: 2000 });
    }).toPass();
  await backToDoc();

  // A list field's tinaField must point at an item (or the embed), not the
  // list itself: Tina renders a list path as an empty form that throws on input.
  const embeds: [string, Locator, string][] = [
    ['accordion', preview.getByText('Click to expand'), 'props.heading'],
    [
      'accordion block',
      preview.getByText('First item', { exact: true }),
      'accordionItems.0.heading',
    ],
    ['card grid', preview.getByText('First card'), 'cards.0.title'],
    [
      'code tabs',
      preview.locator('[data-tabs] [role=tabpanel]:not([hidden])'),
      'tabs.0.name',
    ],
    ['file structure', preview.getByText('index.astro'), 'props.caption'],
    ['image', preview.getByAltText('A llama').first(), 'image.alt'],
    [
      'scroll showcase',
      preview.getByText('First panel text.'),
      'showcaseItems.0.title',
    ],
    [
      'type definition',
      preview.getByText('The page title.'),
      'property.0.name',
    ],
  ];
  for (const [name, target, field] of embeds) {
    await test.step(name, async () => {
      await target.click();
      const input = page.locator(`input[name$=".${field}"]`);
      await expect(input).toBeVisible();
      await input.pressSequentially('Q');
      await expect(input).toHaveValue(/Q/);
      expect(errors).toEqual([]);
      await backToDoc();
    });
  }

  // The accordion block's own form, from the divider between its items.
  await preview
    .locator('div:has(> div > hr) > div > hr')
    .first()
    .click({ position: { x: 50, y: 0 } });
  await expect(page.locator('[name$=".fullWidth"]')).toBeAttached();
  await expect(page.getByText('Accordion Items')).toBeVisible();
  expect(errors).toEqual([]);
});

// --- API reference ---------------------------------------------------------

const content = (path: string) =>
  join(process.cwd(), 'e2e/fixtures/site/content', path);

/**
 * Writes a file's own bytes back. On CI Tina's watcher sometimes misses a
 * write that lands soon after another, so a second write makes it re-index.
 */
const nudge = (file: string) => writeFileSync(file, readFileSync(file));

/**
 * What Tina's index serves for a fixture file, as JSON text (or undefined when
 * it has no such document). The collection is the camel-cased content folder
 * (`navigation-bar` is `navigationBar`).
 */
const indexedValues = async (file: string) => {
  const [folder, ...rest] = path.relative(content(''), file).split(path.sep);
  const collection = folder?.replace(/-(\w)/g, (_, c: string) =>
    c.toUpperCase()
  );
  const response = await fetch(
    `${test.info().project.metadata.tinaUrl}/graphql`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        query:
          'query($c:String!,$r:String!){document(collection:$c,relativePath:$r){... on Document{_values}}}',
        variables: { c: collection, r: rest.join('/') },
      }),
      signal: AbortSignal.timeout(5000),
    }
  );
  const { data } = (await response.json()) as {
    data?: { document?: { _values?: unknown } };
  };
  return JSON.stringify(data?.document?._values);
};

/**
 * Writes a fixture file back, then waits until Tina's index serves what it
 * served before the test (`before`), nudging after each miss. Without this the
 * next test can open a page on a stale or half-read file. Throws when Tina
 * never catches up, unless the test itself already failed.
 */
const putBack = async (
  file: string,
  original: string | Buffer,
  before: string,
  testFailed: boolean
) => {
  writeFileSync(file, original);
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if ((await indexedValues(file).catch(() => '')) === before) return;
    nudge(file);
  }
  if (!testFailed) {
    throw new Error(
      `Tina did not re-index ${path.basename(file)} after the test`
    );
  }
};

/**
 * Runs `step` until it passes (reload, then look), nudging the file after each
 * miss. No nudge before the first try: it rewrites the file in place, and a
 * reader can catch it half-written. Every action in `step` needs its own short
 * timeout, so a missing element ends the try instead of the test.
 */
const untilShown = (
  nudgeFile: () => void,
  step: () => Promise<void>,
  timeout?: number
) => {
  let missed = false;
  return expect(async () => {
    if (missed) nudgeFile();
    try {
      await step();
    } catch (error) {
      missed = true;
      throw error;
    }
  }).toPass({ timeout });
};

/**
 * Changes a fixture file for one test and always puts it back, then nudges so
 * Tina indexes the restore before the next test reads it. `run` gets a nudge
 * for the edited file: call it inside a reload-until-shown loop, because Tina
 * can miss the edit itself.
 */
const withEdited = async (
  path: string,
  edit: (text: string) => string,
  run: (nudgeEdit: () => void) => Promise<void>
) => {
  const file = content(path);
  const original = readFileSync(file, 'utf8');
  const before = await indexedValues(file);
  writeFileSync(file, edit(original));
  let failed = true;
  try {
    await run(() => nudge(file));
    failed = false;
  } finally {
    await putBack(file, original, before, failed);
  }
};

// Reload loops run apiTab more than once, and Tina remembers edit mode, so the
// button is only there the first time. Wait for the button or the tab, press
// the button only if it is there, and bound every step so a loop can retry.
const apiTab = async (page: Page) => {
  // A hash-only navigation would keep the form that is already open
  await page.goto('about:blank');
  await page.goto(enNav);
  const enter = page.getByRole('button', { name: 'Enter Edit Mode' });
  const tab = page.getByText('API Tab', { exact: true }).first();
  // The form can take a while to load on a slow runner: 15s is still below
  // the 20s expect timeout, so a loop can retry.
  await enter.or(tab).first().waitFor({ timeout: 15000 });
  if (await enter.isVisible()) await enter.click({ timeout: 15000 });
  await tab.click({ timeout: 15000 });
};

const group = (page: Page, name: RegExp | string) =>
  page.getByText(name, { exact: typeof name === 'string' });

const readNavGroups = () => {
  const nav = JSON.parse(
    readFileSync(content('navigation-bar/docs-navigation-bar.json'), 'utf8')
  ) as {
    tabs: { _template: string; supermenuGroup: { apiGroup?: string }[] }[];
  };
  return nav.tabs
    .filter((tab) => tab._template === 'apiTab')
    .flatMap((tab) => tab.supermenuGroup)
    .flatMap((item) => (item.apiGroup ? [JSON.parse(item.apiGroup)] : []));
};

// These tests change fixture files, so the edit project runs one test at a time.
test.describe('API group picker', () => {
  test('shows the stored choices, and choosing narrows or clears them', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await apiTab(page);
    await group(page, '🔌 items (fixture-api.json)').click();

    const schema = page.locator('select').nth(0);
    const tag = page.locator('select').nth(1);
    await expect(schema).toHaveValue('fixture-api.json');
    await expect(tag).toHaveValue('items');
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    for (const box of await page.getByRole('checkbox').all()) {
      await expect(box).toBeChecked();
    }

    // Choosing a tag ticks all of its endpoints
    await tag.selectOption('tree');
    await expect(page.getByRole('checkbox')).toHaveCount(1);
    await expect(page.getByRole('checkbox')).toBeChecked();

    // Choosing a different schema (here: none) clears the tag and endpoints
    await schema.selectOption('');
    await expect(page.getByText('Choose a schema and tag')).toBeVisible();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await schema.selectOption('fixture-api.json');
    await expect(page.locator('select').nth(1)).toHaveValue('');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('saving stores {schema, tag, endpoints:[{id}]} with the ticked endpoints', async ({
    page,
  }) => {
    const path = 'navigation-bar/docs-navigation-bar.json';
    await withEdited(
      path,
      (text) => text,
      async (nudgeEdit) => {
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(page.getByRole('checkbox')).toHaveCount(4, {
            timeout: 4000,
          });
        });
        const boxes = page.getByRole('checkbox');
        await boxes.nth(2).uncheck();
        await boxes.nth(3).uncheck();
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(async () => {
          const stored = readNavGroups().find((g) => g.tag === 'items');
          expect(stored).toEqual({
            schema: 'fixture-api.json',
            tag: 'items',
            endpoints: [{ id: 'GET:/items' }, { id: 'POST:/items' }],
          });
        }).toPass();
      }
    );
  });

  test('a group stored with endpoints:[] shows every endpoint ticked, and unticking one stores the rest', async ({
    page,
  }) => {
    const path = 'navigation-bar/docs-navigation-bar.json';
    await withEdited(
      path,
      (text) =>
        text.replace(
          /\\"endpoints\\":\[\{\\"id\\":\\"GET:\/items\\"\}[^\]]*\]/,
          '\\"endpoints\\":[]'
        ),
      async (nudgeEdit) => {
        // [] publishes all four, so all four show as ticked
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(page.getByRole('checkbox')).toHaveCount(4, {
            timeout: 4000,
          });
          for (const box of await page.getByRole('checkbox').all()) {
            await expect(box).toBeChecked({ timeout: 4000 });
          }
        });
        for (const box of await page.getByRole('checkbox').all()) {
          await expect(box).toBeChecked();
        }
        await page.getByRole('checkbox').nth(3).uncheck();
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(async () => {
          const stored = readNavGroups().find((g) => g.tag === 'items');
          expect(stored?.endpoints).toEqual([
            { id: 'GET:/items' },
            { id: 'POST:/items' },
            { id: 'GET:/items/{itemId}' },
          ]);
        }).toPass();
      }
    );
  });

  test('the last ticked endpoint cannot be cleared, so a group never silently publishes all', async ({
    page,
  }) => {
    const path = 'navigation-bar/docs-navigation-bar.json';
    await withEdited(
      path,
      (text) => text,
      async (nudgeEdit) => {
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(page.getByRole('checkbox')).toHaveCount(4, {
            timeout: 4000,
          });
        });
        const boxes = page.getByRole('checkbox');
        await boxes.nth(1).uncheck();
        await boxes.nth(2).uncheck();
        await boxes.nth(3).uncheck();
        await expect(boxes.nth(0)).toBeChecked();
        await expect(boxes.nth(0)).toBeDisabled();
        await expect(boxes.nth(1)).not.toBeChecked();
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(async () => {
          const stored = readNavGroups().find((g) => g.tag === 'items');
          expect(stored?.endpoints).toEqual([{ id: 'GET:/items' }]);
        }).toPass();
      }
    );
  });

  test('removing a group leaves the other with its own value, not the removed one’s', async ({
    page,
  }) => {
    await apiTab(page);
    const rows = page.locator('[aria-roledescription="sortable"]');
    await expect(rows).toHaveText([
      /Introduction/,
      /items/,
      /Unnamed API group/,
    ]);

    // Remove the first API group: the empty one must not show its choices
    await rows.nth(1).getByRole('button').last().click();
    await expect(rows).toHaveText([/Introduction/, /Unnamed API group/]);
    await rows.nth(1).click();
    await expect(page.getByText('Choose a schema and tag')).toBeVisible();
    // This group's own value: a schema, no tag, nothing ticked
    await expect(page.locator('select').nth(1)).toHaveValue('');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
  });

  test('reordering groups keeps each group’s own value and display', async ({
    page,
  }) => {
    await apiTab(page);
    const rows = page.locator('[aria-roledescription="sortable"]');
    await expect(rows).toHaveText([
      /Introduction/,
      /items/,
      /Unnamed API group/,
    ]);

    // Drag "items" below the empty group. Tina's list needs a held press and slow moves.
    const from = await rows.nth(1).boundingBox();
    const to = await rows.nth(2).boundingBox();
    if (!from || !to) throw new Error('rows are not laid out');
    const x = from.x + 16;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(200);
    for (let step = 1; step <= 30; step++) {
      await page.mouse.move(
        x,
        from.y +
          from.height / 2 +
          (step * (to.y - from.y + to.height * 0.6)) / 30
      );
      await page.waitForTimeout(25);
    }
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(rows).toHaveText([
      /Introduction/,
      /Unnamed API group/,
      /items/,
    ]);

    // Each group shows its own value in its new position
    // Let the drop animation finish before clicking
    await page.waitForTimeout(600);
    await group(page, '🔌 Unnamed API group').click();
    await expect(page.getByText('Choose a schema and tag')).toBeVisible();
    await expect(page.locator('select').nth(1)).toHaveValue('');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'API Tab' }).click();
    await group(page, '🔌 items (fixture-api.json)').click();
    await expect(page.locator('select').nth(1)).toHaveValue('items');
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    await page.getByRole('button', { name: 'API Tab' }).click();

    // Removing the first of the two leaves the other's value intact
    await rows.nth(1).getByRole('button').last().click();
    await expect(rows).toHaveText([/Introduction/, /items/]);
    await rows.nth(1).click();
    await expect(page.locator('select').nth(1)).toHaveValue('items');
    await expect(page.getByRole('checkbox')).toHaveCount(4);
  });

  test('removing the second group leaves the first intact', async ({
    page,
  }) => {
    await apiTab(page);
    const rows = page.locator('[aria-roledescription="sortable"]');
    await rows.nth(2).getByRole('button').last().click();
    await expect(rows).toHaveText([/Introduction/, /items/]);
    await rows.nth(1).click();
    await expect(page.locator('select').nth(0)).toHaveValue('fixture-api.json');
    await expect(page.locator('select').nth(1)).toHaveValue('items');
    await expect(page.getByRole('checkbox')).toHaveCount(4);
  });

  test('a stored endpoint that is gone shows a warning on that group only', async ({
    page,
  }) => {
    const path = 'navigation-bar/docs-navigation-bar.json';
    await withEdited(
      path,
      (text) => text.replace('GET:/items/{itemId}', 'GET:/gone'),
      async (nudgeEdit) => {
        // Reload until Tina shows the edit
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(page.getByRole('alert')).toContainText('GET:/gone', {
            timeout: 4000,
          });
        });
        // Kept, and shown as a ticked "missing" entry the editor can remove
        await expect(page.getByLabel('GET:/gone (missing)')).toBeChecked();
        await page.getByRole('button', { name: 'API Tab' }).click();
        await group(page, '🔌 Unnamed API group').click();
        await expect(page.getByRole('alert')).toHaveCount(0);
      }
    );
  });

  test('a group whose only endpoint is gone says why it is locked, and unlocks once another is ticked', async ({
    page,
  }) => {
    const path = 'navigation-bar/docs-navigation-bar.json';
    await withEdited(
      path,
      (text) =>
        text.replace(
          /\\"endpoints\\":\[\{\\"id\\":\\"GET:\/items\\"\}[^\]]*\]/,
          '\\"endpoints\\":[{\\"id\\":\\"GET:/gone\\"}]'
        ),
      async (nudgeEdit) => {
        const stale = page.getByLabel('GET:/gone (missing)');
        // Reload until Tina shows the edit
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(stale).toBeChecked({ timeout: 4000 });
        });
        await expect(stale).toBeDisabled();
        await expect(page.getByRole('alert')).toContainText(
          'Tick another endpoint, then untick it to remove'
        );
        await expect(page.getByRole('alert')).not.toContainText(
          'Untick to remove.'
        );
        await expect(
          page.getByText(
            'A group needs at least one endpoint: tick another first'
          )
        ).toBeVisible();
        await page.getByRole('checkbox').first().check();
        await expect(stale).toBeEnabled();
        // The row disappears once unticked, so click it instead of waiting on its state
        await stale.click();
        await expect(stale).toHaveCount(0);
        await expect(page.getByRole('alert')).toHaveCount(0);
      }
    );
  });

  test('the endpoint list scrolls, and the picker is no wider than Tina’s own fields on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await apiTab(page);
    // A native field in the same panel is the width to stay within
    const native = await page
      .locator('input[type="text"]')
      .first()
      .boundingBox();
    await group(page, '🔌 items (fixture-api.json)').click();
    await expect(page.getByRole('checkbox')).toHaveCount(4);
    const select = await page.locator('select').first().boundingBox();
    if (!native || !select) throw new Error('fields are not laid out');
    expect(select.x + select.width).toBeLessThanOrEqual(
      native.x + native.width + 1
    );
    const list = page.locator('fieldset');
    expect(await list.evaluate((el) => getComputedStyle(el).overflowY)).toBe(
      'auto'
    );
    expect(
      await list.evaluate((el) => getComputedStyle(el).maxHeight)
    ).not.toBe('none');
  });
});

test.describe('API schema collection', () => {
  test('text that is not an OpenAPI document shows a field error and cannot be saved', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await page.goto(
      '/admin/index.html#/collections/edit/apiSchema/fixture-api'
    );
    await enterEditMode(page);
    const field = page.locator('textarea[name="apiSchema"]');
    for (const [text, message] of [
      ['{nope', 'not valid JSON'],
      ['{}', 'not an OpenAPI document'],
      ['{"openapi":"3.0.0"}', 'missing "paths"'],
    ] as const) {
      await field.fill(text);
      await field.blur();
      await expect(page.getByText(message)).toBeVisible();
    }
    expect(errors.filter((e) => !/validat/i.test(e))).toEqual([]);
  });
});

test.describe('apiReference embed', () => {
  test('the picker lists schemas and endpoints; choosing one narrows the preview', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await page.goto('/admin/index.html#/~/docs/api-documentation/all-routes');
    await enterEditMode(page);
    const preview = page.frameLocator('#tina-iframe');
    await expect(preview.locator('.api-endpoint')).toHaveCount(6);

    await expect(async () => {
      await preview.locator('.api-reference').click();
      await expect(page.locator('select').first()).toBeVisible({
        timeout: 2000,
      });
    }).toPass();
    await expect(page.locator('select').nth(0)).toHaveValue('fixture-api.json');
    const endpoint = page.locator('select').nth(1);
    await expect(endpoint.locator('option')).toHaveCount(7); // All endpoints + 6
    await endpoint.selectOption('GET:/tree');
    await expect(preview.locator('.api-endpoint')).toHaveCount(1);
    await expect(preview.locator('.api-endpoint code').first()).toHaveText(
      '/tree'
    );
    expect(errors).toEqual([]);
  });

  test('an embed with nothing chosen shows a hint in the preview', async ({
    request,
  }) => {
    const response = await request.post(
      '/tina-island/doc?locale=en&path=api-documentation/empty.mdx',
      {
        headers: { 'content-type': 'application/x-tina-preview+json' },
        data: '{}',
      }
    );
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Choose a schema');
    expect(html).toContain('The end.');
  });

  test('a missing endpoint shows an inline error and the rest of the preview renders', async ({
    request,
  }) => {
    await withEdited(
      'docs/api-documentation/overview.mdx',
      (text) => text.replace('get:/items', 'get:/gone'),
      async (nudgeEdit) => {
        // Tina reindexes a changed file a moment later
        await untilShown(nudgeEdit, async () => {
          const response = await request.post(
            '/tina-island/doc?locale=en&path=api-documentation/overview.mdx',
            {
              headers: { 'content-type': 'application/x-tina-preview+json' },
              data: '{}',
              timeout: 5000,
            }
          );
          expect(response.status()).toBe(200);
          const html = await response.text();
          expect(html).toContain('role="alert"');
          expect(html).toContain(
            'fixture-api.json: endpoint &quot;GET:/gone&quot; not found'
          );
          expect(html).toContain('API overview');
        });
      }
    );
  });

  test('a schema edit shows in the doc and nav islands and on a full reload, without a restart', async ({
    request,
  }) => {
    await withEdited(
      'apiSchema/fixture-api.json',
      (text) => text.replaceAll('List items', 'List items FRESH'),
      async (nudgeEdit) => {
        const post = (url: string) =>
          request.post(url, {
            headers: { 'content-type': 'application/x-tina-preview+json' },
            data: '{}',
            timeout: 5000,
          });
        await untilShown(nudgeEdit, async () => {
          const doc = await (
            await post(
              '/tina-island/doc?locale=en&path=api-documentation/overview.mdx'
            )
          ).text();
          expect(doc).toContain('List items FRESH');
          const nav = await (
            await post(
              '/tina-island/nav?locale=en&current=/docs/api-documentation/overview'
            )
          ).text();
          expect(nav).toContain('List items FRESH');
          const full = await (
            await request.get('/docs/api-documentation/all-routes', {
              timeout: 5000,
            })
          ).text();
          expect(full).toContain('List items FRESH');
        });
      }
    );
  });
});

// --- Doc paths in dev -------------------------------------------------------

// Only the nav check: with E2E_CONTENT_ROOT, @tinacms/astro watches the repo's
// content folder, not the fixture's, so Astro's route cache is not cleared for
// a new or renamed fixture file and its own URL can't be checked here.
test('renaming a nav-linked doc keeps pages rendering without a restart', async ({
  request,
}) => {
  const doc = content('docs/guides/locales.mdx');
  const renamed = content('docs/guides/locales-renamed.mdx');
  const navFile = content('navigation-bar/docs-navigation-bar.json');
  const docText = readFileSync(doc, 'utf8');
  const navText = readFileSync(navFile, 'utf8');
  const [docBefore, navBefore] = [
    await indexedValues(doc),
    await indexedValues(navFile),
  ];
  const get = (url: string) => request.get(url, { timeout: 10000 });
  // Lists every doc path once, which a process-wide cache would keep.
  expect((await get('/docs/guides/deploying')).status()).toBe(200);

  let failed = true;
  try {
    // A rename in the admin moves the file and updates the nav reference.
    renameSync(doc, renamed);
    writeFileSync(
      navFile,
      navText.replace('guides/locales.mdx', 'guides/locales-renamed.mdx')
    );
    await untilShown(
      () => {
        nudge(renamed);
        nudge(navFile);
      },
      async () => {
        const page = await get('/docs/guides/deploying');
        const html = await page.text();
        expect(html).not.toContain('Navigation points to a missing page');
        expect(html).toContain('href="/docs/guides/locales-renamed"');
        expect(page.status()).toBe(200);
      }
    );
    failed = false;
  } finally {
    rmSync(renamed, { force: true });
    await putBack(doc, docText, docBefore, failed);
    await putBack(navFile, navText, navBefore, failed);
  }
});

// --- Picker states ----------------------------------------------------------

/** Opens a docs page form and selects its first API Reference block, which opens the picker. */
const openEmbedPicker = async (page: Page, doc: string) => {
  await page.goto(`/admin/index.html#/collections/edit/docs/${doc}`);
  await page.reload();
  const enter = page.getByRole('button', { name: 'Enter Edit Mode' });
  const block = page.getByText('API Reference', { exact: true });
  await enter.or(block).first().waitFor({ timeout: 8000 });
  if (await enter.isVisible()) await enter.click({ timeout: 5000 });
  await block.click({ timeout: 5000 });
  await expect(page.locator('select').first()).toBeVisible({ timeout: 5000 });
};

const embedPath = 'docs/api-documentation/empty.mdx';

test.describe('API picker states', () => {
  test('an embed whose endpoint is gone shows a warning and keeps its value', async ({
    page,
  }) => {
    await withEdited(
      embedPath,
      (text) =>
        text.replace(
          'schemaFile=""',
          'schemaFile="fixture-api.json|GET:/gone"'
        ),
      async (nudgeEdit) => {
        await untilShown(nudgeEdit, async () => {
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByRole('alert')).toContainText('GET:/gone', {
            timeout: 4000,
          });
        });
        // Kept as a selected, labelled "missing" option; nothing was changed
        await expect(page.locator('select').nth(1)).toHaveValue('GET:/gone');
        await expect(
          page.locator('select').nth(1).locator('option:checked')
        ).toHaveText('GET:/gone (missing)');
        await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
        // An editor action is the only thing that changes it
        await page.locator('select').nth(1).selectOption('GET:/items');
        await expect(page.getByRole('alert')).toHaveCount(0);
      }
    );
  });

  test('an embed whose schema is gone shows a warning and keeps its value', async ({
    page,
  }) => {
    await withEdited(
      embedPath,
      (text) => text.replace('schemaFile=""', 'schemaFile="gone.json"'),
      async (nudgeEdit) => {
        await untilShown(nudgeEdit, async () => {
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByRole('alert')).toContainText('gone.json', {
            timeout: 4000,
          });
        });
        await expect(page.locator('select').first()).toHaveValue('gone.json');
      }
    );
  });

  const overflows = (el: Locator) =>
    el.evaluate((node) => node.scrollWidth > node.clientWidth + 1);

  test('long endpoint labels and the description wrap in the group picker on a phone', async ({
    page,
  }) => {
    const longSummary =
      'List every item that this deliberately long summary describes in far more words than a phone shows';
    await withEdited(
      'apiSchema/fixture-api.json',
      (text) => text.replace('List items', longSummary),
      async (nudgeEdit) => {
        await page.setViewportSize({ width: 390, height: 800 });
        // Reload until Tina shows the edit
        await untilShown(nudgeEdit, async () => {
          await apiTab(page);
          await group(page, '🔌 items (fixture-api.json)').click({
            timeout: 5000,
          });
          await expect(page.getByText(longSummary)).toBeVisible({
            timeout: 4000,
          });
        });
        expect(await overflows(page.locator('fieldset'))).toBe(false);
        expect(
          await overflows(page.getByText(/Pick a schema, then a tag/))
        ).toBe(false);
      }
    );
  });

  test('the description wraps in the embed picker on a phone', async ({
    page,
  }) => {
    await withEdited(
      embedPath,
      (text) => text.replace('schemaFile=""', 'schemaFile="fixture-api.json"'),
      async (nudgeEdit) => {
        // The embed form opens from the editor, so open it wide, then shrink.
        // Reload until Tina shows the edit.
        await untilShown(nudgeEdit, async () => {
          await page.goto('about:blank');
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByText(/An API Schema file/)).toBeVisible({
            timeout: 4000,
          });
        });
        await page.setViewportSize({ width: 390, height: 800 });
        expect(await overflows(page.getByText(/An API Schema file/))).toBe(
          false
        );
      }
    );
  });

  test('with no schemas both pickers say to add one first', async ({
    page,
  }) => {
    const schema = content('apiSchema/fixture-api.json');
    const original = readFileSync(schema, 'utf8');
    unlinkSync(schema);
    try {
      await expect(async () => {
        await apiTab(page);
        await page.getByText('🔌 items (fixture-api.json)').click({
          timeout: 5000,
        });
        await expect(
          page.getByText('Add a schema in API Schema first')
        ).toBeVisible({ timeout: 3000 });
      }).toPass();
      await expect(page.locator('select')).toHaveCount(0);

      await page.goto(
        '/admin/index.html#/collections/edit/docs/api-documentation/empty'
      );
      await page.reload();
      // Edit mode is already on in this session, so there may be no button to press
      const enter = page.getByRole('button', { name: 'Enter Edit Mode' });
      const block = page.getByText('API Reference', { exact: true });
      await enter.or(block).first().waitFor();
      if (await enter.isVisible()) await enter.click();
      await block.click();
      await expect(
        page.getByText('Add a schema in API Schema first')
      ).toBeVisible();
      await expect(page.locator('select')).toHaveCount(0);
    } finally {
      writeFileSync(schema, original);
    }
  });

  test('a schema that does not parse shows an inline error in the island, not a 500', async ({
    request,
  }) => {
    const broken = content('apiSchema/broken.json');
    writeFileSync(broken, JSON.stringify({ apiSchema: '{nope' }));
    try {
      await withEdited(
        'docs/api-documentation/overview.mdx',
        (text) => text.replace('fixture-api.json', 'broken.json'),
        async (nudgeEdit) => {
          const post = (url: string) =>
            request.post(url, {
              headers: { 'content-type': 'application/x-tina-preview+json' },
              data: '{}',
              timeout: 5000,
            });
          await untilShown(nudgeEdit, async () => {
            const doc = await post(
              '/tina-island/doc?locale=en&path=api-documentation/overview.mdx'
            );
            expect(doc.status()).toBe(200);
            const html = await doc.text();
            expect(html).toContain('role="alert"');
            expect(html).toContain('broken.json: not valid JSON');
            expect(html).toContain('API overview');
          });
          // The sidebar island renders too, with the other groups
          const nav = await post(
            '/tina-island/nav?locale=en&current=/docs/api-documentation/overview'
          );
          expect(nav.status()).toBe(200);
          expect(await nav.text()).toContain('List items');
        }
      );
    } finally {
      unlinkSync(broken);
    }
  });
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

/** Runs `body`, then puts the file back exactly as it was. */
const restoring = async (file: string, body: () => Promise<void>) => {
  const original = fs.readFileSync(file);
  const before = await indexedValues(file);
  let failed = true;
  try {
    await body();
    failed = false;
  } finally {
    await putBack(file, original, before, failed);
  }
};

/**
 * Clicks Save and returns the file once Tina has written it. Tina rewrites the
 * file in place, so a read can catch it empty; wait for real content, and for
 * `until` when the caller knows what the save must contain.
 */
const save = async (page: Page, file: string, until?: string) => {
  const before = fs.readFileSync(file, 'utf8');
  // The file changes before Tina's request finishes; leaving the page in
  // between aborts it ("Failed to fetch"), so wait for the POSTs to settle.
  const inflight = new Set<Request>();
  const started = (r: Request) => r.method() === 'POST' && inflight.add(r);
  const ended = (r: Request) => inflight.delete(r);
  page.on('request', started);
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  try {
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
    await expect.poll(() => inflight.size).toBe(0);
  } finally {
    page.off('request', started);
    page.off('requestfinished', ended);
    page.off('requestfailed', ended);
  }
  return fs.readFileSync(file, 'utf8');
};

/** The first Monaco editor, with a failure message that names the CDN when it never loads. */
const monacoEditor = async (page: Page) => {
  const editor = page.locator('.monaco-editor').first();
  await expect(
    editor,
    'Monaco did not load: the code field fell back to a textarea. Is cdn.jsdelivr.net reachable?'
  ).toBeVisible({ timeout: 30000 });
  return editor;
};

type MonacoWindow = typeof globalThis & {
  monaco: {
    editor: {
      getEditors: () => {
        getValue: () => string;
        focus: () => void;
        setPosition: (position: unknown) => void;
        getModel: () => {
          getFullModelRange: () => { getEndPosition: () => unknown };
        } | null;
      }[];
    };
  };
};

const editorText = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as MonacoWindow).monaco.editor
      .getEditors()[0]
      ?.getValue()
  );

/** Focuses the first editor with the cursor after its last character. */
const focusEditorEnd = (page: Page) =>
  page.evaluate(() => {
    const editor = (
      window as unknown as MonacoWindow
    ).monaco.editor.getEditors()[0];
    const end = editor?.getModel()?.getFullModelRange().getEndPosition();
    if (!editor || !end) throw new Error('no Monaco editor model');
    editor.setPosition(end);
    editor.focus();
  });

/** Opens the admin-fields page and one of its embeds from the body field. */
const openEmbed = async (page: Page, embed: string) => {
  // A hash-only navigation would keep the form that is already open
  await page.goto('about:blank');
  await page.goto(adminFieldsUrl);
  await maybeEnterEditMode(page);
  // Bounded (below the 20s expect timeout) so a reload loop can retry
  const pill = page.getByText(embed, { exact: true }).last();
  await pill.waitFor({ timeout: 15000 });
  await pill.click({ timeout: 5000 });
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
        // Reload until Tina shows the new redirect
        await untilShown(
          () => nudge(settingsFile),
          async () => {
            await page.goto('about:blank');
            await page.goto(settingsUrl);
            await maybeEnterEditMode(page);
            await expect(
              page.getByText(longSource.slice(1), { exact: true })
            ).toBeVisible({ timeout: 4000 });
          }
        );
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

        const editor = await monacoEditor(page);
        await expect(editor).toContainText('const a = 1;');
        await expect(page.getByText('�')).toHaveCount(0);

        // Cursor to the end through the editor, not a key chord, then type
        const before = await editorText(page);
        await focusEditorEnd(page);
        await page.keyboard.type('\nconst d = 4;');
        await expect
          .poll(() => editorText(page), { message: 'typed text in the editor' })
          .toBe(`${before}\nconst d = 4;`);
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

    test('fast typing under a slow CPU keeps its order', async ({ page }) => {
      const errors = failOnErrors(page);
      await restoring(adminFieldsDoc, async () => {
        await page.goto(adminFieldsUrl);
        await maybeEnterEditMode(page);
        await page
          .getByText('Code Accordion (Recipe)', { exact: true })
          .last()
          .click();
        await monacoEditor(page);
        const before = await editorText(page);
        await focusEditorEnd(page);

        // A slow main thread makes the form's value lag the editor by renders;
        // with no delay between keys the editor was reset to older text.
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
        const typed = '\nconst fast = 12345678;';
        await page.keyboard.type(typed, { delay: 0 });
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

        await expect
          .poll(() => editorText(page), { message: 'typed text in the editor' })
          .toBe(`${before}${typed}`);
        // The form kept it too: it saves
        await save(page, adminFieldsDoc, stored('const fast = 12345678;'));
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

  const publicDir = path.join(import.meta.dirname, '../public');

  /**
   * Uploads `body` through Tina's media manager and picks it for the image
   * field currently on screen (`which` picks among several image fields).
   * Returns the stored `src`. The caller deletes the file from public.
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
      .poll(async () => (await page.request.get(`/${name}`)).status())
      .toBe(200);
    await page.getByRole('button', { name: 'Refresh' }).click();
    const card = page.getByText(name, { exact: true }).first();
    await card.click();
    await page.getByRole('button', { name: 'Insert' }).click();
    return `/${name}`;
  };

  // The media manager's thumbnail can request a new upload before Astro serves it.
  const uploadNoise = /\/admin-fields-\d/;

  const unique = (ext: string) =>
    `admin-fields-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;

  const removeUploads = (...names: string[]) => {
    for (const name of names)
      fs.rmSync(path.join(publicDir, name), { force: true });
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
            `src: "/${name}",\\s*width: 3,\\s*height: 2,\\s*alt: "Fixture image"`
          )
        );

        // Editing the alt text alone leaves src and size alone
        await page.getByLabel('Alt Text').fill('New alt');
        const edited = await save(page, adminFieldsDoc);
        expect(edited).toMatch(
          new RegExp(
            `src: "/${name}",\\s*width: 3,\\s*height: 2,\\s*alt: "New alt"`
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
            new RegExp(`src: "/${name}",\\s*alt: "Fixture image"`)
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
            `src: "/${name}",\\s*width: ${w},\\s*height: ${h},\\s*alt: "${alt}"`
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
            new RegExp(`<img[^>]*src="/${b}"[^>]*width="5"[^>]*height="4"`)
          );
          expect(html).toMatch(
            new RegExp(`<img[^>]*src="/${c}"[^>]*width="7"[^>]*height="6"`)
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
      await untilShown(
        () => nudge(adminFieldsDoc),
        async () => {
          await page.goto('about:blank');
          await openEmbed(page, 'File Structure');
          await expect(page.getByText('missing parent')).toBeVisible({
            timeout: 4000,
          });
        },
        30000
      );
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
        // Tina can read the doc half-written and show a blank form: reload,
        // and nudge after each miss so it indexes the finished file.
        await untilShown(
          () => nudge(adminFieldsDoc),
          async () => {
            await p.goto('about:blank');
            await p.goto(url);
            await maybeEnterEditMode(p);
            const pill = p.getByText('File Structure', { exact: true }).last();
            await pill.waitFor({ timeout: 10000 });
            await pill.click({ timeout: 5000 });
            await expect(p.getByText('10 items total')).toBeVisible({
              timeout: 4000,
            });
          },
          90000
        );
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

// ---------------------------------------------------------------------------
// Colour Scheme (Settings `colorScheme`). Each test writes the fixture Settings
// for a moment, then restores it.
// ---------------------------------------------------------------------------

test.describe('colour scheme', () => {
  test.describe.configure({ mode: 'serial' });

  const docPage = '/docs/getting-started/installation';
  const homePage = '/docs';
  const endpoint = '/docs/api-documentation/items/post-items';
  const errorText = 'Enter a hex colour such as #7C3AED';

  let writes = 0;
  /** Writes the Settings file with `colorScheme` and a unique title, so a reader can tell when Tina has re-indexed it. */
  const withScheme = (colorScheme?: object, extra: object = {}) => {
    const config = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    const title = `Fixture ${Date.now()}-${writes++}`;
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({ ...config, title, ...extra, colorScheme }, null, 2)
    );
    return title;
  };
  /** Writes the scheme, then waits until the dev server's pages carry the new title (Tina re-indexes on its own schedule). */
  const apply = async (
    page: Page,
    colorScheme: object | undefined,
    extra: object = {}
  ) => {
    const title = withScheme(colorScheme, extra);
    await untilShown(
      () => nudge(settingsFile),
      async () => {
        const html = await (
          await page.request.get(docPage, { timeout: 5000 })
        ).text();
        expect(html.includes(`content="${title}"`), `page has ${title}`).toBe(
          true
        );
      }
    );
  };
  const rgb = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
  };
  const colorOf = (page: Page, selector: string, prop = 'color') =>
    page
      .locator(selector)
      .first()
      .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const view = async (page: Page, url: string, dark: boolean) => {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await page.goto(url);
    await page.evaluate(
      (isDark) => document.documentElement.classList.toggle('dark', isDark),
      dark
    );
  };
  const aside = '[data-site-sidebar]';
  const wrapper = '.bg-background-color';
  /** The colours a reader sees on the elements the scheme can change. */
  const look = async (page: Page) => ({
    h1: await colorOf(page, 'h1'),
    active: await colorOf(page, '[aria-current="page"]'),
    tocActive: await colorOf(page, '.toc-item[data-active] a'),
    tocBar: await colorOf(
      page,
      '.toc-item[data-active] > div',
      'border-right-color'
    ),
    wrapper: await colorOf(page, wrapper, 'background-color'),
    aside: await colorOf(page, aside, 'background-color'),
    asideImage: await colorOf(page, aside, 'background-image'),
  });

  /** Opens Settings once Tina serves the file with `title`. */
  const openSettings = async (page: Page, title: string) => {
    await untilShown(
      () => nudge(settingsFile),
      async () => {
        await page.goto('about:blank');
        await page.goto(settingsUrl);
        await maybeEnterEditMode(page);
        expect(
          await page
            .locator('input[name="title"]')
            .inputValue({ timeout: 5000 })
        ).toBe(title);
      }
    );
  };
  const openGroup = async (page: Page, ...groups: string[]) => {
    for (const group of ['Colour Scheme', ...groups]) {
      await page.getByRole('button', { name: group }).click();
    }
  };
  const field = (page: Page, label: string) =>
    page
      .getByText(label, { exact: true })
      .locator('xpath=..')
      .getByRole('button')
      .first();

  test('a custom primary beats the theme in light and dark, on every page type', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await restoring(settingsFile, async () => {
      await apply(
        page,
        { siteColors: { primaryStart: '#7C3AED' } },
        { selectedTheme: 'tina' }
      );
      for (const url of [docPage, endpoint, '/no-such-page']) {
        for (const dark of [false, true]) {
          await view(page, url, dark);
          expect(await colorOf(page, 'h1')).toBe(rgb('#7C3AED'));
        }
      }
      for (const dark of [false, true]) {
        await view(page, homePage, dark);
        // A body heading (card grid) blends from the custom colour
        expect(
          await colorOf(page, 'h2.brand-primary-gradient', 'background-image')
        ).toContain('rgb(124, 58, 237)');
        await view(page, docPage, dark);
        expect(await colorOf(page, '[aria-current="page"]')).toBe(
          rgb('#7C3AED')
        );
        expect(
          await colorOf(page, 'nav[aria-label="Breadcrumb"] [aria-hidden]')
        ).toBe(rgb('#7C3AED'));
      }
      await expect(page.locator('style[data-site-colors]')).toHaveCount(1);
    });
    expect(errors.filter((e) => !/404/.test(e))).toEqual([]);
  });

  test('secondary, ToC, background and sidebar colours land on the right elements, and the toggle turns the background off', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      await apply(page, {
        siteColors: {
          primaryStart: '#112233',
          secondaryStart: '#445566',
          secondaryEnd: '#778899',
          rightHandSideActiveColor: '#AA0000',
          rightHandSideInactiveColor: '#00AA00',
        },
        customColorToggle: { disableColor: false, colorValue: '#FFEEDD' },
        leftSidebarBackground: '#CCDDEE',
      });
      for (const dark of [false, true]) {
        await view(page, docPage, dark);
        const root = async (name: string) =>
          (await colorOf(page, ':root', name)).trim();
        expect(await root('--brand-primary-gradient-end')).toBe('#112233');
        expect(await root('--brand-secondary-gradient-start')).toBe('#445566');
        expect(await root('--brand-secondary-gradient-end')).toBe('#778899');
        expect(await root('--brand-primary-hover')).not.toBe('#112233');
        expect(await root('--brand-secondary')).toBe('#445566');
        expect(await colorOf(page, '.toc-item:not([data-active]) a')).toBe(
          rgb('#00AA00')
        );
        const active = await look(page);
        expect(active.tocActive).toBe(rgb('#AA0000'));
        expect(active.tocBar).toBe(rgb('#AA0000'));
        expect(active.wrapper).toBe(rgb('#FFEEDD'));
        expect(active.aside).toBe(rgb('#CCDDEE'));
        expect(active.asideImage).toBe('none');
      }

      // Hovering an inactive entry shows --neutral-text
      await page.locator('.toc-item:not([data-active]) a').first().hover();
      const neutral = (await colorOf(page, ':root', '--neutral-text')).trim();
      expect(await colorOf(page, '.toc-item:not([data-active]) a')).not.toBe(
        rgb('#00AA00')
      );
      expect(neutral).not.toBe('');

      // Start-only secondary is solid
      await apply(page, { siteColors: { secondaryStart: '#445566' } });
      await view(page, docPage, true);
      expect(
        (await colorOf(page, ':root', '--brand-secondary-gradient-end')).trim()
      ).toBe('#445566');
      expect((await colorOf(page, ':root', '--brand-secondary')).trim()).toBe(
        '#445566'
      );
    });
  });

  test('Back and Next titles show the neutral text colour, and the primary text colour on hover', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      // In Indigo, --brand-primary-text differs from --brand-primary
      await apply(page, undefined, { selectedTheme: 'indigo' });
      for (const dark of [false, true]) {
        await view(page, endpoint, dark); // Has both links
        const root = async (name: string) =>
          rgb((await colorOf(page, ':root', name)).trim());
        for (const rel of ['prev', 'next']) {
          const link = page.locator(`a[rel="${rel}"]`);
          const title = link.locator('> span').last();
          await expect(title).toHaveCSS('color', await root('--neutral-text'));
          await link.hover();
          await expect(title).toHaveCSS(
            'color',
            await root('--brand-primary-text')
          );
        }
      }
    });
  });

  test('with only a primary the ToC follows it; with nothing the ToC and sidebar keep the theme', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      await apply(page, undefined);
      await view(page, docPage, false);
      const base = await look(page);
      expect(base.asideImage).toContain('linear-gradient');
      const themePrimary = (
        await colorOf(page, ':root', '--brand-primary')
      ).trim();
      const secondary = (
        await colorOf(page, ':root', '--neutral-text-secondary')
      ).trim();
      expect(base.tocActive).toBe(
        await page.evaluate((c) => {
          const el = document.createElement('i');
          el.style.color = c;
          document.body.append(el);
          const out = getComputedStyle(el).color;
          el.remove();
          return out;
        }, themePrimary)
      );
      expect(await colorOf(page, '.toc-item:not([data-active]) a')).toBe(
        await page.evaluate((c) => {
          const el = document.createElement('i');
          el.style.color = c;
          document.body.append(el);
          const out = getComputedStyle(el).color;
          el.remove();
          return out;
        }, secondary)
      );

      await apply(page, { siteColors: { primaryStart: '#7C3AED' } });
      await view(page, docPage, false);
      const custom = await look(page);
      expect(custom.tocActive).toBe(rgb('#7C3AED'));
      expect(custom.tocBar).toBe(rgb('#7C3AED'));
    });
  });

  test('an empty, null or disabled scheme changes nothing', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      await apply(page, undefined);
      await view(page, docPage, false);
      const before = await look(page);
      for (const scheme of [
        {},
        { siteColors: { primaryStart: null, primaryEnd: '' } },
        { customColorToggle: { disableColor: true, colorValue: '#FFEEDD' } },
        { leftSidebarBackground: null },
      ]) {
        await apply(page, scheme);
        await view(page, docPage, false);
        await expect(page.locator('style[data-site-colors]')).toHaveCount(0);
        expect(await look(page)).toEqual(before);
      }
    });
  });

  test('bad values are dropped from the page, the rest still apply, and the page gains no elements', async ({
    page,
    request,
  }) => {
    await restoring(settingsFile, async () => {
      const good = { secondaryStart: '#445566' };
      await apply(page, { siteColors: good });
      await page.goto(docPage);
      const elements = () =>
        page.evaluate(() => document.querySelectorAll('*').length);
      const baseline = await elements();
      const h1 = await colorOf(page, 'h1');
      for (const bad of [
        'red',
        'rgb(0,0,0)',
        '#12',
        '#abcd',
        ' #fff',
        '#000;}body{display:none}',
        '</style><script>alert(1)</script>',
      ]) {
        await apply(page, { siteColors: { ...good, primaryStart: bad } });
        const raw = await (await request.get(docPage)).text();
        const style = raw.match(/<style[^>]*data-site-colors[^>]*>([^<]*)/);
        // The scheme is in the server-rendered head
        expect(raw.split('</head>')[0]).toContain('data-site-colors');
        expect(style?.[1]).toContain('#445566');
        expect(style?.[1]).not.toContain(bad.trim());
        expect(raw).not.toContain('alert(1)');
        await page.goto(docPage);
        expect(await elements()).toBe(baseline);
        expect(await colorOf(page, 'h1')).toBe(h1);
      }
    });
  });

  test('a scheme adds no scripts, and the dev theme switcher keeps the custom colour', async ({
    page,
  }) => {
    const scripts = async () => {
      await page.goto(docPage);
      return page
        .locator('script[src]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('src')));
    };
    await restoring(settingsFile, async () => {
      await apply(page, undefined);
      const without = await scripts();
      await apply(page, { siteColors: { primaryStart: '#7C3AED' } });
      expect(await scripts()).toEqual(without);

      for (const theme of ['tina', 'blossom', 'lake', 'pine', 'indigo']) {
        await view(page, docPage, false);
        await page.locator('#theme-name').selectOption(theme);
        await expect(page.locator('html')).toHaveClass(
          new RegExp(`theme-${theme}`)
        );
        expect(await colorOf(page, 'h1')).toBe(rgb('#7C3AED'));
      }
      await page.evaluate(() => document.documentElement.classList.add('dark'));
      expect(await colorOf(page, 'h1')).toBe(rgb('#7C3AED'));
    });
  });

  test('the form lists the fields after Theme, saves a picked colour in the tina-docs shape, and fits a phone with the picker on the last field', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const errors = failOnErrors(page);
    await restoring(settingsFile, async () => {
      await page.goto(settingsUrl);
      await maybeEnterEditMode(page);
      const y = async (text: string) =>
        (await page.getByText(text, { exact: true }).first().boundingBox())
          ?.y ?? -1;
      const theme = await y('Theme');
      const group =
        (
          await page
            .getByRole('button', { name: /^Colour Scheme/ })
            .boundingBox()
        )?.y ?? -1;
      // The Title label also holds its help text, so measure the input
      const title =
        (await page.locator('input[name="title"]').boundingBox())?.y ?? -1;
      expect(theme).toBeLessThan(group);
      expect(group).toBeLessThan(title);

      await openGroup(page, 'Site Colours');
      for (const label of [
        'Primary colour',
        'Primary gradient end',
        'Secondary colour',
        'Secondary gradient end',
        'ToC active colour',
        'ToC inactive colour',
      ]) {
        await expect(page.getByText(label, { exact: true })).toBeVisible();
      }
      await field(page, 'Primary colour').click();
      const hex = page.getByRole('textbox', { name: '#000000 or color name' });
      await hex.fill('red');
      await hex.blur();
      const saved = JSON.parse(await save(page, settingsFile, 'colorScheme'));
      expect(saved.colorScheme.siteColors.primaryStart.toUpperCase()).toBe(
        '#FF0000'
      );
      expect(JSON.stringify(saved.colorScheme)).not.toContain('#000000');
      expect(saved.colorScheme.leftSidebarBackground ?? null).toBeNull();

      // Typing text that is not a colour leaves the stored value alone
      await field(page, 'Primary colour').click();
      await hex.fill('not a colour');
      await hex.blur();
      await expect(page.getByRole('button', { name: '#FF0000' })).toBeVisible();

      // Page Background group, then the last colour field's picker
      await page.getByRole('button', { name: 'Colour Scheme' }).last().click();
      await expect(page.getByText('Page Background')).toBeVisible();
      await expect(page.getByText('Left sidebar background')).toBeVisible();
      await field(page, 'Left sidebar background').click();
      const inside = async (locator: Locator) => {
        const box = await locator.boundingBox();
        expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
      };
      await inside(hex);
      await inside(page.getByRole('button', { name: 'Clear color' }));
      await inside(page.getByRole('button', { name: 'Select color #FFFFFF' }));
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
    expect(errors).toEqual([]);
    await context.close();
  });

  test('the Use the theme background toggle saves disableColor and keeps the colour', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      const title = withScheme({
        customColorToggle: { disableColor: false, colorValue: '#FFEEDD' },
      });
      await openSettings(page, title);
      await openGroup(page, 'Page Background');
      await page.getByText('Use the theme background', { exact: true }).click();
      const saved = JSON.parse(await save(page, settingsFile, 'disableColor'));
      expect(saved.colorScheme.customColorToggle.disableColor).toBe(true);
      expect(saved.colorScheme.customColorToggle.colorValue.toUpperCase()).toBe(
        '#FFEEDD'
      );
      await expect
        .poll(async () => {
          await page.goto(docPage);
          return colorOf(page, wrapper, 'background-color');
        })
        .not.toBe(rgb('#FFEEDD'));
    });
  });

  test('a hand-edited bad colour shows a field error until the editor picks or clears a colour', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      for (const way of ['pick', 'clear'] as const) {
        const title = withScheme({
          siteColors: { primaryStart: 'not-a-colour' },
        });
        await openSettings(page, title);
        await openGroup(page, 'Site Colours');
        await expect(page.getByText(errorText)).toBeVisible();
        await expect(
          page.getByRole('button', { name: 'Save', exact: true })
        ).toBeDisabled();
        await field(page, 'Primary colour').click();
        await page
          .getByRole('button', {
            name: way === 'pick' ? 'Select color #D0021B' : 'Clear color',
          })
          .click();
        await expect(page.getByText(errorText)).toHaveCount(0);
        const saved = JSON.parse(await save(page, settingsFile, 'colorScheme'));
        const value = saved.colorScheme.siteColors.primaryStart ?? null;
        if (way === 'pick') expect(value.toUpperCase()).toBe('#D0021B');
        else expect(value || null).toBeNull(); // cleared: empty or null
      }
    });
  });

  test('a hand-edited bad colour blocks Save inside its group, and is kept (and ignored by the page) when the editor saves another setting', async ({
    page,
  }) => {
    const saveButton = page.getByRole('button', { name: 'Save', exact: true });
    const crumb = (name: string) =>
      page
        .getByRole('navigation', { name: 'breadcrumb' })
        .getByRole('button', { name, exact: true });
    await restoring(settingsFile, async () => {
      const cases: {
        scheme: object;
        groups: string[];
        // Changes another setting in the same group
        change?: () => Promise<void>;
        read: (saved: any) => unknown;
        bad: string;
      }[] = [
        {
          scheme: { siteColors: { primaryStart: 'not-a-colour' } },
          groups: ['Site Colours'],
          change: async () => {
            await field(page, 'Primary gradient end').click();
            await page
              .getByRole('button', { name: 'Select color #D0021B' })
              .click();
          },
          read: (saved) => saved.colorScheme.siteColors.primaryStart,
          bad: 'not-a-colour',
        },
        {
          scheme: { customColorToggle: { colorValue: '#abcd' } },
          groups: ['Page Background'],
          change: async () => {
            await page
              .getByText('Use the theme background', { exact: true })
              .click();
          },
          read: (saved) => saved.colorScheme.customColorToggle.colorValue,
          bad: '#abcd',
        },
        {
          scheme: { leftSidebarBackground: 'rgb(0,0,0)' },
          groups: [],
          read: (saved) => saved.colorScheme.leftSidebarBackground,
          bad: 'rgb(0,0,0)',
        },
      ];
      for (const { scheme, groups, change, read, bad } of cases) {
        const title = withScheme(scheme);
        await openSettings(page, title);
        // The form opens, and the editor can open the group that holds the bad field
        await openGroup(page, ...groups);
        await expect(page.getByText(errorText)).toBeVisible();
        if (change) {
          await change();
          await expect(page.getByText(errorText)).toBeVisible();
          await expect(saveButton).toBeDisabled();
        }

        // Leave without fixing it, then change another setting
        for (const name of [
          ...groups.slice(0, 1).map(() => 'Colour Scheme'),
          'config',
        ]) {
          await crumb(name).click();
        }
        await page.locator('input[name="title"]').fill(`${title} edited`);
        await expect(saveButton).toBeEnabled();
        const saved = JSON.parse(await save(page, settingsFile, 'edited'));
        expect(saved.title).toBe(`${title} edited`);
        expect(read(saved)).toBe(bad);

        // The page still ignores the bad value
        await expect
          .poll(async () => {
            const raw = await (await page.request.get(docPage)).text();
            return raw.includes(`content="${title} edited"`)
              ? raw.includes('data-site-colors') || raw.includes(bad)
              : 'stale';
          })
          .toBe(false);
      }
    });
  });

  test('clearing a colour in the form saves without an error and the page returns to the theme colour', async ({
    page,
  }) => {
    await restoring(settingsFile, async () => {
      await apply(page, undefined);
      await view(page, docPage, false);
      const theme = await colorOf(page, 'h1');

      const title = withScheme({ siteColors: { primaryStart: '#7C3AED' } });
      await openSettings(page, title);
      await openGroup(page, 'Site Colours');
      await field(page, 'Primary colour').click();
      await page.getByRole('button', { name: 'Clear color' }).click();
      await expect(page.getByText(errorText)).toHaveCount(0);
      const saved = JSON.parse(await save(page, settingsFile, 'colorScheme'));
      expect(saved.colorScheme?.siteColors?.primaryStart || null).toBeNull();
      await expect
        .poll(async () => {
          await page.goto(docPage);
          return colorOf(page, 'h1');
        })
        .toBe(theme);
    });
  });

  test('the form opens without errors for a missing, partial or full colorScheme', async ({
    page,
  }) => {
    const errors = failOnErrors(page);
    await restoring(settingsFile, async () => {
      const full = {
        siteColors: {
          primaryStart: '#112233',
          primaryEnd: '#112244',
          secondaryStart: '#445566',
          secondaryEnd: '#445577',
          rightHandSideActiveColor: '#AA0000',
          rightHandSideInactiveColor: '#00AA00',
        },
        customColorToggle: { disableColor: false, colorValue: '#FFEEDD' },
        leftSidebarBackground: '#CCDDEE',
      };
      for (const scheme of [
        undefined,
        {},
        { leftSidebarBackground: '#CCDDEE' },
        { siteColors: { primaryStart: '#112233' } },
        { customColorToggle: { disableColor: true } },
        full,
      ]) {
        const title = withScheme(scheme);
        await openSettings(page, title);
        await openGroup(page, 'Site Colours');
        await expect(page.getByText('Primary colour')).toBeVisible();
        await expect(page.getByText(errorText)).toHaveCount(0);
      }
    });
    expect(errors).toEqual([]);
  });
});
