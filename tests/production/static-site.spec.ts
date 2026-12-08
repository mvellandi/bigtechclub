import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('the production root and Club Web use Pocket Atlas', async ({ page }) => {
  for (const path of ['/', '/club-web/', '/club-web/?variant=reading-room']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: /Find your way/ })).toBeVisible();
    await expect(page.locator('#root')).toHaveAttribute('data-variant', 'pocket-atlas');
    await expect(page.getByRole('button', { name: 'Variants' })).toHaveCount(0);
    expect(await page.evaluate(() => window.workspaceBridge)).toBeUndefined();
  }
  expect(existsSync('docs/review/index.html')).toBe(false);
  expect(existsSync('docs/canvas/index.html')).toBe(false);
});

test('direct production hash routes load and keep their search on reload', async ({ page }) => {
  await page.goto('/#/book/frame?section=part-0');
  await expect(page.getByRole('heading', { name: 'Frame the problem', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a task', exact: true })).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Choose a task', exact: true })).toBeFocused();

  await page.goto('/club-web/#/members?place=Berlin');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('2 members');
  await expect(page.locator('.member-card').first()).toHaveCSS('border-radius', '20px');
  await page.getByRole('link', { name: 'Mina Rao' }).click();
  await expect(page.getByRole('heading', { name: 'Mina Rao', exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('2 members');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'Mina Rao', exact: true })).toBeVisible();
});

test('missing records retain their route ID and unknown routes show a missing page', async ({ page }) => {
  await page.goto('/club-web/#/members/missing');
  await expect(page.locator('main')).toHaveAttribute('data-route-id', 'member');
  await expect(page.locator('[data-review-id="not-found"]')).toContainText('Member not found');
  await page.goto('/club-web/#/missing');
  await expect(page.locator('[data-review-id="not-found"]')).toContainText('This trail does not exist');
});

test('Twitter and the email load as static entries', async ({ page }) => {
  await page.goto('/twitter/?variant=live-desk&scenario=empty-profile#/');
  await expect(page.getByRole('heading', { name: 'Big Tech Club', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Posts' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Like post' }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Posts' })).toBeVisible();
  await page.goto('/email/');
  await expect(page.getByRole('heading', { name: 'Frame the problem' })).toBeVisible();
});

test('the production output excludes the review queue', async ({ page, request }) => {
  const response = await request.post('/__review_queue', {
    data: { type: 'history' }, headers: { 'x-review-queue': '1' },
  });
  expect(response.status()).toBe(404);
  await page.goto('/club-web/');
  expect(await page.locator('meta[name="workspace-review-commit"]').count()).toBe(0);
});
