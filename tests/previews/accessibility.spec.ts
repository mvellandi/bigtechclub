import AxeBuilder from '@axe-core/playwright';
import { type Page } from '@playwright/test';
import { expect, test } from '../support/browser';

async function scan(page: Page) {
  // The Effect UI DevTools overlay is a development tool, not part of the application.
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('iframe[data-effect-ui-devtools]')
    .analyze();
  expect(result.violations.map(violation => ({
    rule: violation.id, targets: violation.nodes.map(node => node.target),
  }))).toEqual([]);
}

const routes = [
  { url: '/club-web/', heading: /Find your way/ },
  { url: '/club-web/?variant=field-quest#/members', heading: 'Member directory' },
  { url: '/club-web/?variant=reading-room#/book/frame', heading: 'Frame the problem' },
  { url: '/twitter/', heading: 'Big Tech Club' },
  { url: '/twitter/?variant=live-desk', heading: 'Big Tech Club' },
] as const;

for (const { url, heading } of routes) {
  test(`accessibility scan of ${url}`, async ({ page }) => {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await scan(page);
  });
}

test('accessibility scan of the open navigation dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/club-web/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog', { name: 'Where to next?' })).toBeVisible();
  await scan(page);
});

test('accessibility scan of the directory select and live tabs', async ({ page }) => {
  await page.goto('/club-web/#/members');
  await page.getByRole('combobox', { name: 'Location or region' }).click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await scan(page);
  await page.goto('/club-web/#/live');
  await expect(page.getByRole('tab', { name: 'Live', exact: true })).toHaveAttribute('aria-selected', 'true');
  await scan(page);
});
