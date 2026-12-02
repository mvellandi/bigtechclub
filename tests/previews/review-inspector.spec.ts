import { type Page } from '@playwright/test';
import { expect, test, waitForSettled } from '../support/browser';

const board = '/review/?variants=pocket-atlas,field-quest&width=390&inspector=layered';

function frame(page: Page, variant: string) {
  return page.frameLocator(`iframe[title="${variant} at 390 px"]`);
}

async function selectMembersTrail(page: Page) {
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Field Quest').locator('.quest-trails > a').filter({ hasText: 'Find members' }).click({ position: { x: 5, y: 5 } });
  await waitForSettled(page);
}

test('layer 0 of the layered inspector is an empty panel', async ({ page }) => {
  await page.goto(board + '&layer=0');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector).toBeVisible();
  await selectMembersTrail(page);
  await expect(inspector).toHaveText('');
  await expect(page.getByRole('combobox', { name: 'Layer', exact: true })).toHaveValue('0');
});

test('the layer control adds one layer at a time and keeps it in the board URL', async ({ page }) => {
  await page.goto(board + '&layer=1');
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('region', { name: 'Target' })).toBeVisible();
  await expect(inspector.getByRole('heading', { name: 'Layout' })).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Layer', exact: true }).selectOption('2');
  await waitForSettled(page);
  await expect(page).toHaveURL(/inspector=layered&layer=2/);
  await expect(inspector.getByRole('heading', { name: 'Layout' })).toBeVisible();
  await expect(inspector.getByRole('region', { name: 'Note and details' })).toHaveCount(0);
});

test('the layout layer aligns both Field Quest trail links without CSS names', async ({ page }) => {
  await page.goto(board + '&layer=3');
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const target = inspector.getByRole('region', { name: 'Target' });
  await expect(target).toContainText('trail-link (members)');
  await expect(target).toContainText('1 element · Field Quest · All widths');

  await target.getByRole('button', { name: 'Every trail-link' }).click();
  await waitForSettled(page);
  await expect(target).toContainText('2 elements · Field Quest · All widths');

  const links = frame(page, 'Field Quest').locator('.quest-trails > a');
  const atlasLink = frame(page, 'Pocket Atlas').getByRole('main').getByRole('link', { name: /Find members/ });
  const atlasDisplay = await atlasLink.evaluate(node => getComputedStyle(node).display);

  await inspector.getByRole('group', { name: 'Display' }).getByRole('button', { name: 'Flex' }).click();
  await waitForSettled(page);
  await expect.poll(() => links.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).display))).toEqual(['flex', 'flex']);
  expect(await atlasLink.evaluate(node => getComputedStyle(node).display)).toBe(atlasDisplay);

  await inspector.getByRole('group', { name: 'Align' }).getByRole('button', { name: 'End' }).click();
  await waitForSettled(page);
  await expect.poll(() => links.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).alignItems))).toEqual(['end', 'end']);

  const gap = inspector.getByRole('textbox', { name: 'Gap' });
  const before = Number(await gap.inputValue());
  await inspector.getByRole('button', { name: 'Increase gap' }).click();
  await waitForSettled(page);
  await expect(gap).toHaveValue(String(before + 1));
  await expect.poll(() => links.first().evaluate(node => getComputedStyle(node).rowGap)).toBe(`${before + 1}px`);

  const details = inspector.getByRole('region', { name: 'Note and details' });
  await details.getByText('CSS and runtime').click();
  await expect(details).toContainText('display');
  await expect(details).toContainText('→ flex');

  await inspector.getByRole('button', { name: 'Reset Display' }).click();
  await waitForSettled(page);
  await expect.poll(() => links.first().evaluate(node => getComputedStyle(node).display)).not.toBe('flex');
  await expect(page.getByRole('region', { name: 'Field Quest changes' })).toContainText('align-items');
});
