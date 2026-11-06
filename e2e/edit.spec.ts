import { type Page, expect, test } from '@playwright/test';

// Fail a navigation test on any page error or console.error
const failOnErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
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
  await page.goto(
    '/admin/index.html#/~/docs/tinadocs-features/code-components'
  );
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
    'Code Components Live'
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
