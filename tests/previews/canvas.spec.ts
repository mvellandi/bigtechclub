import AxeBuilder from '@axe-core/playwright';
import { type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { experiences } from '../../src/workspace/experiences.dev';
import { expect, test, waitForSettled } from '../support/browser';

// The local baseline can be absent, so each test supplies its own screenshots.
async function withScreenshots(page: Page) {
  const image = PNG.sync.write(new PNG({ width: 390, height: 844, fill: true }));
  await page.route('**/.visual-baseline/**', route => route.request().url().endsWith('baseline.json')
    ? route.fulfill({ json: { ref: 'main', sha: 'a'.repeat(40), createdAt: '2026-12-04T12:00:00.000Z', complete: true } })
    : route.fulfill({ contentType: 'image/png', body: image }));
}

const homeName = 'Club Web, Field Quest: Home';
const tile = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const zoom = (page: Page) => page.getByTitle('Zoom to 100% (0)');

async function inView(page: Page, name: string) {
  await expect.poll(async () => {
    const box = await tile(page, name).boundingBox();
    const view = await page.locator('.canvas-view').boundingBox();
    return box && view && box.x >= view.x && box.y >= view.y
      && box.x + box.width <= view.x + view.width && box.y + box.height <= view.y + view.height;
  }).toBe(true);
}

test.beforeEach(async ({ page }) => { await withScreenshots(page); });

test('the launcher opens a canvas that shows a tile for every named preview', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Canvas' }).click();
  await waitForSettled(page);
  const names = experiences.flatMap(app => app.previews.flatMap(group => group.links.map(link => `${app.name}, ${group.name}: ${link.label}`)));
  await expect(page.locator('.tile')).toHaveCount(names.length);
  for (const name of names) await inView(page, name);
  await expect(page.getByRole('status')).toContainText('Screenshots: aaaaaaa');
  await expect(tile(page, homeName).locator('img')).toHaveAttribute('src', /phone\/club-web-field-quest-home\.png$/);
  await page.getByRole('button', { name: 'Desktop (1440 px)' }).click();
  await expect(tile(page, homeName).locator('img')).toHaveAttribute('src', /desktop\/club-web-field-quest-home\.png$/);
  for (const name of names) await inView(page, name);
  await expect(page.locator('iframe:not([data-effect-ui-devtools])')).toHaveCount(0);
});

test('a tile opens the live page, steps to the next preview, and gives focus back', async ({ page }) => {
  await page.goto('/canvas/');
  await waitForSettled(page);
  await tile(page, homeName).click();
  const viewer = page.getByRole('dialog', { name: 'Home' });
  await expect(viewer).toContainText('Club Web · Field Quest');
  const frame = page.frameLocator('iframe[title="Field Quest, Home at 390 px"]');
  await expect(frame.locator('#root')).toHaveAttribute('data-variant', 'field-quest');
  await expect(frame.getByRole('button', { name: 'Variants' })).toBeHidden();

  // Field Quest focuses its own page after it loads. The viewer keeps the keyboard.
  await waitForSettled(page);
  await expect(page.locator('.stage iframe')).not.toBeFocused();
  await page.keyboard.press('ArrowRight');
  const next = experiences[0].previews.find(group => group.name === 'Field Quest')!.links[1].label;
  await expect(page.getByRole('dialog', { name: next })).toBeVisible();
  await expect(page).toHaveURL(/preview=club-web-field-quest-/);
  await waitForSettled(page);
  await page.frameLocator('.stage iframe').getByRole('heading', { name: 'Member directory' }).click();
  await expect(page.locator('.stage iframe')).toBeFocused();
  await page.reload();
  await expect(page.getByRole('dialog', { name: next })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tile(page, `Club Web, Field Quest: ${next}`)).toBeFocused();
  await expect(page).not.toHaveURL(/preview=/);
});

test('Review opens the same variant, route, and scenario on the board', async ({ page }) => {
  await page.goto('/canvas/?preview=club-web-field-quest-long-member-profile');
  await page.getByRole('link', { name: 'Review on the board' }).click();
  await expect(page).toHaveURL(/\/review\//);
  await expect(page.locator('.board-state')).toContainText('/members/mina-rao · scenario long-profile');
  await expect(page.getByRole('checkbox', { name: 'Field Quest' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Pocket Atlas' })).not.toBeChecked();

  await page.goto('/canvas/?preview=email-chapter-announcement-frame-the-problem');
  await expect(page.getByRole('dialog', { name: 'Frame the problem' })).toBeVisible();
  await expect(page.frameLocator('.stage iframe').getByRole('heading', { name: 'Frame the problem' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Review on the board' })).toHaveCount(0);
});

test('a drag pans without opening a tile, and the wheel pans and zooms', async ({ page }) => {
  await page.goto('/canvas/');
  await waitForSettled(page);
  const start = (await tile(page, homeName).boundingBox())!;
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 4 });
  await page.mouse.up();
  await waitForSettled(page);
  const dragged = (await tile(page, homeName).boundingBox())!;
  expect(dragged.x - start.x).toBeCloseTo(60, 0);
  expect(dragged.y - start.y).toBeCloseTo(40, 0);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.mouse.wheel(30, 20);
  await expect.poll(async () => Math.round((await tile(page, homeName).boundingBox())!.x - dragged.x)).toBe(-30);
  const before = parseInt(await zoom(page).innerText());
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -40);
  await page.keyboard.up('Control');
  await expect.poll(async () => parseInt(await zoom(page).innerText())).toBeGreaterThan(before);

  // The URL keeps the place, so Back from a page returns to it.
  await expect(page).toHaveURL(/camera=/);
  await waitForSettled(page);
  const placed = (await tile(page, homeName).boundingBox())!;
  await page.reload();
  await waitForSettled(page);
  expect((await tile(page, homeName).boundingBox())!.x).toBeCloseTo(placed.x, -1);
  // A click after a drag opens the tile as usual.
  await tile(page, homeName).click();
  await expect(page.getByRole('dialog', { name: 'Home' })).toBeVisible();
});

test('the keyboard moves between tiles, and the camera follows', async ({ page }) => {
  await page.goto('/canvas/');
  await waitForSettled(page);
  await page.keyboard.press('0');
  await expect(zoom(page)).toHaveText('100%');
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.keyboard.press('ArrowRight');
  const [first, second] = experiences[0].previews[0].links.map(link => `Club Web, ${experiences[0].previews[0].name}: ${link.label}`);
  await expect(tile(page, first)).toBeFocused();
  await inView(page, first);
  await page.keyboard.press('ArrowRight');
  await expect(tile(page, second)).toBeFocused();
  await inView(page, second);
  await page.keyboard.press('1');
  await expect(zoom(page)).not.toHaveText('100%');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('a checkout without screenshots names the command and still opens pages', async ({ page }) => {
  await page.unroute('**/.visual-baseline/**');
  await page.route('**/.visual-baseline/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto('/canvas/');
  await expect(page.getByRole('status')).toContainText('npm run test:visual:baseline -- main');
  await tile(page, homeName).click();
  await expect(page.getByRole('dialog', { name: 'Home' })).toBeVisible();
});

test('accessibility scan of the canvas and the viewer', async ({ page }) => {
  await page.goto('/canvas/');
  await waitForSettled(page);
  const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .exclude('iframe').analyze()).violations.map(violation => ({ rule: violation.id, targets: violation.nodes.map(node => node.target) }));
  expect(await scan()).toEqual([]);
  await tile(page, homeName).click();
  await expect(page.getByRole('dialog', { name: 'Home' })).toBeVisible();
  expect(await scan()).toEqual([]);
});
