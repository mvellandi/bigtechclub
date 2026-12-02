import { type Page } from '@playwright/test';
import { expect, test, waitForSettled } from '../support/browser';

const board = '/review/?variants=pocket-atlas,field-quest&width=390&inspector=layered';

function frame(page: Page, variant: string) {
  return page.frameLocator(`iframe[title="${variant} at 390 px"]`);
}

const trails = (page: Page) => frame(page, 'Field Quest').locator('.quest-trails > a');

async function selectMembersTrail(page: Page, part: 'link' | 'heading' = 'link') {
  await page.getByRole('button', { name: 'Select element' }).click();
  const link = trails(page).filter({ hasText: 'Find members' });
  // The picking layer covers the page, so the click skips the actionability check and lands on the layer.
  if (part === 'heading') await link.locator('strong').click({ force: true });
  else await link.click({ position: { x: 5, y: 5 }, force: true });
  await waitForSettled(page);
}

const computed = (page: Page, property: string) =>
  trails(page).evaluateAll((nodes, name) => nodes.map(node => getComputedStyle(node).getPropertyValue(name)), property);

test('layer 0 of the layered inspector is an empty panel', async ({ page }) => {
  await page.goto(board + '&layer=0');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector).toBeVisible();
  await selectMembersTrail(page);
  await expect(inspector).toHaveText('');
  await expect(page.getByRole('combobox', { name: 'Layer', exact: true })).toHaveValue('0');
});

test('the layer control adds one section at a time and keeps it in the board URL', async ({ page }) => {
  await page.goto(board + '&layer=1');
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('region', { name: 'Target' })).toBeVisible();
  await expect(inspector.getByRole('region', { name: 'Layout' })).toHaveCount(0);

  await page.getByRole('combobox', { name: 'Layer', exact: true }).selectOption('2');
  await waitForSettled(page);
  await expect(page).toHaveURL(/inspector=layered&layer=2/);
  await expect(inspector.getByRole('region', { name: 'Layout' })).toBeVisible();
  await expect(inspector.getByRole('region', { name: 'Size' })).toHaveCount(0);
});

test('icon controls lay out both Field Quest trail links and show mixed values', async ({ page }) => {
  await page.goto(board + '&layer=6');
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const atlasLink = frame(page, 'Pocket Atlas').getByRole('main').getByRole('link', { name: /Find members/ });
  const atlasDisplay = await atlasLink.evaluate(node => getComputedStyle(node).display);

  await inspector.getByRole('button', { name: 'Every trail-link' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('button', { name: '2 elements in Field Quest' })).toBeVisible();
  await expect(inspector.getByRole('textbox', { name: 'Height' })).toHaveAttribute('placeholder', 'Mixed');

  await inspector.getByRole('group', { name: 'Flow' }).getByRole('button', { name: 'Horizontal' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'display')).toEqual(['flex', 'flex']);
  await expect.poll(() => computed(page, 'flex-direction')).toEqual(['row', 'row']);
  expect(await atlasLink.evaluate(node => getComputedStyle(node).display)).toBe(atlasDisplay);

  await inspector.getByRole('group', { name: 'Alignment' }).getByRole('button', { name: 'Align bottom right' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'justify-content')).toEqual(['end', 'end']);
  await expect.poll(() => computed(page, 'align-items')).toEqual(['end', 'end']);

  const gap = inspector.getByRole('textbox', { name: 'Gap' });
  const before = Number(await gap.inputValue());
  await gap.focus();
  await page.keyboard.press('ArrowUp');
  await waitForSettled(page);
  await expect(gap).toHaveValue(String(before + 1));
  await expect.poll(() => computed(page, 'row-gap')).toEqual([`${before + 1}px`, `${before + 1}px`]);

  await inspector.getByRole('group', { name: 'Width mode' }).getByRole('button', { name: 'Hug contents' }).click();
  await waitForSettled(page);
  await expect(inspector.getByRole('textbox', { name: 'Width', exact: true })).toBeDisabled();

  await inspector.getByRole('region', { name: 'Fill' }).getByRole('button', { name: 'Remove fill' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'background-color')).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
  await expect(inspector.getByRole('region', { name: 'Fill' }).getByRole('button', { name: 'Add fill' })).toBeVisible();

  await inspector.getByRole('button', { name: 'Reset layout' }).click();
  await waitForSettled(page);
  await expect.poll(() => computed(page, 'display')).toEqual(['grid', 'grid']);
  const changes = page.getByRole('region', { name: 'Field Quest changes' });
  await expect(changes).toContainText('background-color');
  await expect(changes).not.toContainText('flex-direction');
});

test('the Text section appears only for an element with its own text, and icons have tooltips', async ({ page }) => {
  await page.goto(board + '&layer=6');
  await selectMembersTrail(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  await expect(inspector.getByRole('region', { name: 'Text' })).toHaveCount(0);

  await selectMembersTrail(page, 'heading');
  await expect(inspector.getByRole('region', { name: 'Text' })).toBeVisible();
  await expect(inspector.getByRole('textbox', { name: 'Font weight' })).toHaveValue('700');

  await inspector.getByRole('group', { name: 'Flow' }).getByRole('button', { name: 'Horizontal' }).hover();
  await expect(page.locator('.tip-popup', { hasText: 'Horizontal' })).toBeVisible();
});

test('selection reads the normal state of an element with hover styles', async ({ page }) => {
  await page.goto(board);
  const button = frame(page, 'Pocket Atlas').getByRole('link', { name: 'Explore the landscape' });
  const hovered = () => button.evaluate(node => node.matches(':hover'));
  const background = () => button.evaluate(node => getComputedStyle(node).backgroundColor);
  expect(await background()).toBe('rgba(0, 0, 0, 0)');
  await button.hover();
  expect(await hovered()).toBe(true);
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');

  await page.getByRole('button', { name: 'Select element' }).click();
  await button.hover({ force: true });
  expect(await hovered()).toBe(false);
  await button.click({ force: true });
  await waitForSettled(page);
  const fill = page.getByRole('region', { name: 'Inspector' }).getByRole('region', { name: 'Fill' });
  await expect(fill.getByRole('button', { name: 'Add fill' })).toBeVisible();
});
