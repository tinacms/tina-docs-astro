import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

// --- API reference ---------------------------------------------------------

const content = (path: string) =>
  join(process.cwd(), 'e2e/fixtures/site/content', path);

/** Changes a fixture file for one test and always puts it back. */
const withEdited = async (
  path: string,
  edit: (text: string) => string,
  run: () => Promise<void>
) => {
  const file = content(path);
  const original = readFileSync(file, 'utf8');
  writeFileSync(file, edit(original));
  try {
    await run();
  } finally {
    writeFileSync(file, original);
  }
};

const apiTab = async (page: Page) => {
  await page.goto(enNav);
  await enterEditMode(page);
  await page.getByText('API Tab', { exact: true }).first().click();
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
      async () => {
        await apiTab(page);
        await group(page, '🔌 items (fixture-api.json)').click();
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
      async () => {
        await apiTab(page);
        await group(page, '🔌 items (fixture-api.json)').click();
        await expect(page.getByRole('alert')).toContainText('GET:/gone');
        // Kept, and shown as a ticked "missing" entry the editor can remove
        await expect(page.getByLabel('GET:/gone (missing)')).toBeChecked();
        await page.getByRole('button', { name: 'API Tab' }).click();
        await group(page, '🔌 Unnamed API group').click();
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
      async () => {
        // Tina reindexes a changed file a moment later
        await expect(async () => {
          const response = await request.post(
            '/tina-island/doc?locale=en&path=api-documentation/overview.mdx',
            {
              headers: { 'content-type': 'application/x-tina-preview+json' },
              data: '{}',
            }
          );
          expect(response.status()).toBe(200);
          const html = await response.text();
          expect(html).toContain('role="alert"');
          expect(html).toContain(
            'fixture-api.json: endpoint &quot;GET:/gone&quot; not found'
          );
          expect(html).toContain('API overview');
        }).toPass();
      }
    );
  });

  test('a schema edit shows in the doc and nav islands and on a full reload, without a restart', async ({
    request,
  }) => {
    await withEdited(
      'apiSchema/fixture-api.json',
      (text) => text.replaceAll('List items', 'List items FRESH'),
      async () => {
        const post = (url: string) =>
          request.post(url, {
            headers: { 'content-type': 'application/x-tina-preview+json' },
            data: '{}',
          });
        await expect(async () => {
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
            await request.get('/docs/api-documentation/all-routes')
          ).text();
          expect(full).toContain('List items FRESH');
        }).toPass();
      }
    );
  });
});
