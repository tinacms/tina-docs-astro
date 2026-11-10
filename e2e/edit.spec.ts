import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Locator, type Page, expect, test } from '@playwright/test';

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
      async () => {
        await apiTab(page);
        await group(page, '🔌 items (fixture-api.json)').click();
        // [] publishes all four, so all four show as ticked
        await expect(page.getByRole('checkbox')).toHaveCount(4);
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
      async () => {
        await apiTab(page);
        await group(page, '🔌 items (fixture-api.json)').click();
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

// --- Picker states ----------------------------------------------------------

/** Opens a docs page form and selects its first API Reference block, which opens the picker. */
const openEmbedPicker = async (page: Page, doc: string) => {
  await page.goto(`/admin/index.html#/collections/edit/docs/${doc}`);
  await page.reload();
  await enterEditMode(page);
  await page.getByText('API Reference', { exact: true }).click();
  await expect(page.locator('select').first()).toBeVisible();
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
      async () => {
        await expect(async () => {
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByRole('alert')).toContainText('GET:/gone');
        }).toPass();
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
      async () => {
        await expect(async () => {
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByRole('alert')).toContainText('gone.json');
        }).toPass();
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
      async () => {
        await page.setViewportSize({ width: 390, height: 800 });
        await apiTab(page);
        await group(page, '🔌 items (fixture-api.json)').click();
        await expect(page.getByText(longSummary)).toBeVisible();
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
      async () => {
        // The embed form opens from the editor, so open it wide, then shrink.
        await expect(async () => {
          await openEmbedPicker(page, 'api-documentation/empty');
          await expect(page.getByText(/An API Schema file/)).toBeVisible();
        }).toPass();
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
        await page.goto(enNav);
        await page.reload();
        await enterEditMode(page);
        await page.getByText('API Tab', { exact: true }).first().click();
        await page.getByText('🔌 items (fixture-api.json)').click();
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
        async () => {
          const post = (url: string) =>
            request.post(url, {
              headers: { 'content-type': 'application/x-tina-preview+json' },
              data: '{}',
            });
          await expect(async () => {
            const doc = await post(
              '/tina-island/doc?locale=en&path=api-documentation/overview.mdx'
            );
            expect(doc.status()).toBe(200);
            const html = await doc.text();
            expect(html).toContain('role="alert"');
            expect(html).toContain('broken.json: not valid JSON');
            expect(html).toContain('API overview');
          }).toPass();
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
