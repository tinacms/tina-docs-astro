import { expect, test } from '@playwright/test';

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
