import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { Story } from 'effect/ui/testing';
import { type FrameLocator, type Page } from '@playwright/test';
import type { Operation, QueueView, RequestRecord } from '../../src/workspace/review/queue/protocol';
import { MemberCard } from '../../src/ui/content';
import { programActions as actionsFor } from '../../src/club-web/state-actions';
import { defaultCopy, programTabs } from '../../src/pages/copy';
import { expect, test, waitForSettled } from '../support/browser';

const board = '/review/?variants=pocket-atlas,field-quest&width=390';
// Board tests read page text from its source definitions or from the page, so a reviewer's text edit does not break them.
// Pocket Atlas uses the default text.
const programActions = actionsFor(defaultCopy);
const tabName = (value: string) => defaultCopy[programTabs.find(tab => tab.value === value)!.label];

function frame(page: Page, variant: string, width = 390) {
  return page.frameLocator(`iframe[title="${variant} at ${width} px"]`);
}

function style(frame: FrameLocator, selector: string, property: string) {
  return frame.locator(selector).first().evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
}

const mina = '[data-review-key="mina-rao"]';
const luca = '[data-review-key="luca-meyer"]';

async function selectCard(page: Page, variant: string, card = mina) {
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, variant).locator(card).click({ force: true });
  const key = card.match(/"(.+)"/)![1];
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: `member-card (${key})` }).click();
}

test('the preview width icons switch both frames and keep the width in the URL', async ({ page }) => {
  await page.goto(board);
  const widths = page.getByRole('group', { name: 'Preview width' });
  const phone = widths.getByRole('button', { name: 'Phone (390 px)' });
  const tablet = widths.getByRole('button', { name: 'Tablet (768 px)' });
  const desktop = widths.getByRole('button', { name: 'Desktop (1280 px)' });
  await expect(widths.getByRole('button')).toHaveCount(3);
  await expect(phone).toHaveAttribute('aria-pressed', 'true');

  await tablet.hover();
  await waitForSettled(page);
  await expect(page.locator('.tip-popup', { hasText: 'Tablet (768 px)' })).toBeVisible();
  await tablet.click();
  await waitForSettled(page);
  await expect(tablet).toHaveAttribute('aria-pressed', 'true');
  await expect(widths.getByRole('button', { pressed: true })).toHaveCount(1);
  await expect(frame(page, 'Pocket Atlas', 768).getByRole('main')).toBeVisible();
  await expect(frame(page, 'Field Quest', 768).getByRole('main')).toBeVisible();

  await tablet.press('ArrowRight');
  await waitForSettled(page);
  await expect(desktop).toBeFocused();
  await desktop.press('Enter');
  await waitForSettled(page);
  await expect(page).toHaveURL(/[?&]width=1280(?:&|$)/);
  await expect(desktop).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(desktop).toHaveAttribute('aria-pressed', 'true');
  await expect(frame(page, 'Pocket Atlas', 1280).getByRole('main')).toBeVisible();
  await expect(frame(page, 'Field Quest', 1280).getByRole('main')).toBeVisible();
});

test('the journey Home, Directory, Member profile, Back stays aligned across variants', async ({ page }) => {
  await page.goto(board);
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const fieldQuest = frame(page, 'Field Quest');
  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Find members' }).click();
  await expect(fieldQuest.getByRole('heading', { name: 'Member directory' })).toBeVisible();
  await expect(page).toHaveURL(/path=%2Fmembers/);
  await waitForSettled(page);
  await expect(pocketAtlas.locator('#root[data-variant="pocket-atlas"] [data-review-key="mina-rao"]')).toBeVisible();
  await expect(fieldQuest.locator('#root[data-variant="field-quest"] [data-review-key="mina-rao"]')).toBeVisible();

  await fieldQuest.getByRole('link', { name: 'Mina Rao' }).click();
  await expect(pocketAtlas.getByRole('heading', { name: 'Mina Rao' })).toBeVisible();
  await expect(page.getByRole('status').first()).toHaveText('/members/mina-rao');

  await pocketAtlas.getByRole('link', { name: 'Member directory' }).click();
  await expect(fieldQuest.getByRole('heading', { name: 'Member directory' })).toBeVisible();
});

test('an inspector edit changes only the selected instance in the selected variant', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  await expect(pocketAtlas.getByRole('link', { name: 'Mina Rao' })).toBeVisible();
  const original = await style(fieldQuest, mina, 'padding-top');
  const atlasOriginal = await style(pocketAtlas, mina, 'padding-top');

  await selectCard(page, 'Field Quest');
  await expect(page.getByLabel('Inspector')).toContainText('MemberCard');
  await expect(page.getByLabel('Inspector')).toContainText('/MemberCard[mina-rao]');
  await expect(page.getByRole('textbox', { name: 'Padding top', exact: true })).toHaveValue(original);

  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('28px');
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('28px');
  expect(await style(fieldQuest, mina, 'padding-bottom')).toBe(original);
  expect(await style(fieldQuest, luca, 'padding-top')).toBe(original);
  expect(await style(pocketAtlas, mina, 'padding-top')).toBe(atlasOriginal);

  const changes = page.getByRole('region', { name: 'Field Quest changes' });
  await expect(changes).toContainText(`padding-top ${original} → 28px`);

  await page.getByLabel('Show changes in previews').uncheck();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe(original);
  await page.getByLabel('Show changes in previews').check();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('28px');

  await page.getByRole('button', { name: 'Reset Padding top' }).click();
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe(original);
  await expect(changes).toBeHidden();
});

test('a click in another preview adds its matching element to the selection, and each edit applies to both variants', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const atlasCaption = page.locator('figcaption').filter({ hasText: 'Pocket Atlas' });
  await expect(pocketAtlas.getByRole('link', { name: 'Mina Rao' })).toBeVisible();
  await selectCard(page, 'Field Quest');
  await waitForSettled(page);
  await expect(atlasCaption).toContainText('click to select here too');

  // A click anywhere in the other preview selects the matching element there. The layer is fixed, so click
  // at its middle, which is in the board's viewport.
  const linkLayer = pocketAtlas.locator('#review-pick');
  const middle = async () => ({ x: 20, y: (await linkLayer.boundingBox())!.height / 2 });
  await linkLayer.click({ position: await middle() });
  await waitForSettled(page);
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveCount(1);
  await expect(fieldQuest.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', '');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', 'additional');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveCSS('outline-color', 'rgb(37, 99, 166)');
  await expect(fieldQuest.locator(`${mina}[data-review-selected]`)).toHaveCSS('outline-color', 'rgb(228, 87, 46)');
  await expect(atlasCaption).toContainText('selected');
  await expect(atlasCaption).toContainText('additional');
  await expect(page.getByLabel('Inspector')).toContainText('Field Quest and Pocket Atlas');

  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('29px');
  await expect.poll(() => style(fieldQuest, mina, 'padding-top')).toBe('29px');
  await expect.poll(() => style(pocketAtlas, mina, 'padding-top')).toBe('29px');
  await expect(pocketAtlas.locator(`${mina}[data-review-selected]`)).toHaveAttribute('data-review-selected', 'additional');
  await expect(page.getByRole('region', { name: 'Pocket Atlas changes' })).toContainText('→ 29px');
  await expect(page.getByRole('region', { name: 'Field Quest changes' })).toContainText('→ 29px');

  // A second click removes the variant from the selection. Escape, also inside a preview, clears the selection.
  await linkLayer.click({ position: await middle() });
  await waitForSettled(page);
  await expect(pocketAtlas.locator('[data-review-selected]')).toHaveCount(0);
  await expect(atlasCaption).toContainText('click to select here too');
  await page.keyboard.press('Escape');
  await waitForSettled(page);
  await expect(page.getByLabel('Inspector')).toHaveCount(0);
  await expect(atlasCaption).not.toContainText('click to select');
});

test('a click selects the exact element, and the scope can include every instance', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  await page.getByRole('button', { name: 'Select element' }).click();
  await fieldQuest.getByRole('link', { name: 'Mina Rao' }).click({ force: true });
  const path = page.getByRole('navigation', { name: 'Element path' });
  await expect(path.getByRole('button', { name: 'a', exact: true })).toHaveAttribute('aria-current', 'true');
  await expect(path.getByRole('button', { name: 'member-card (mina-rao)' })).toBeVisible();

  await page.getByRole('radio', { name: 'The same element in every member-card in Field Quest' }).check();
  await page.getByRole('textbox', { name: 'Font size', exact: true }).fill('31px');
  const name = (key: string) => `[data-review-key="${key}"] .card-title a`;
  await expect.poll(() => style(fieldQuest, name('mina-rao'), 'font-size')).toBe('31px');
  expect(await style(fieldQuest, name('luca-meyer'), 'font-size')).toBe('31px');
});

test('a width-scoped edit applies only to matching preview widths', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const fieldQuest = frame(page, 'Field Quest');
  await selectCard(page, 'Field Quest');
  await page.getByLabel('Widths').selectOption({ label: 'Desktop (≥ 1025 px)' });
  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('28px');
  await expect(page.getByRole('region', { name: 'Field Quest changes' })).toContainText('Desktop');
  expect(await style(fieldQuest, mina, 'padding-top')).not.toBe('28px');
});

test('changes accumulate across pages, survive a reload, and export as one change set', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('28px');

  await page.getByRole('button', { name: 'Clear selection' }).click();
  await frame(page, 'Field Quest').getByRole('link', { name: 'Mina Rao' }).click();
  await expect(frame(page, 'Field Quest').getByRole('heading', { name: 'Mina Rao' })).toBeVisible();
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Field Quest').locator('[data-review-id="member-profile"]').click({ position: { x: 4, y: 4 }, force: true });
  await page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-profile (mina-rao)' }).click();
  await page.getByRole('textbox', { name: 'Gap', exact: true }).fill('3rem');
  await page.getByLabel('Note').fill('Move the avatar above the name at phone width.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status')).toHaveText('Note saved.');

  await page.reload();
  const changes = page.getByRole('region', { name: 'Field Quest changes' });
  await expect(changes.getByText('Field Quest · 3')).toBeVisible();
  await expect(changes.getByRole('button', { name: 'Copy change set' })).toBeHidden();
  await changes.locator('summary').click();
  await expect(changes.getByRole('listitem')).toHaveCount(3);
  await changes.locator('summary').click();
  await expect(changes.getByRole('button', { name: 'Copy change set' })).toBeHidden();
  await changes.locator('summary').click();

  await changes.getByRole('button', { name: 'Copy change set' }).click();
  await waitForSettled(page);
  const set = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(set).toMatchObject({ version: 4, kind: 'review-change-set', variant: 'field-quest', app: 'Club Web' });
  expect(set.changes.map((change: { path: string }) => change.path)).toEqual(['/members', '/members/mina-rao', '/members/mina-rao']);
  expect(set.changes[0]).toMatchObject({
    routeId: 'members',
    element: {
      reviewId: 'member-card', reviewKey: 'mina-rao', selector: '[data-review-id="member-card"][data-review-key="mina-rao"]',
      source: { component: 'MemberCard', file: null, line: null, instancePath: expect.stringContaining('/MemberCard[mina-rao]') },
    },
    scope: { instances: 'one', media: '' },
    style: { property: 'padding-top', after: '28px' },
  });
  expect(set.changes[2]).toMatchObject({ style: null, note: 'Move the avatar above the name at phone width.' });

  // Each change records the owning instance's state. The exported log entries replay to that state.
  const state = set.changes[0].element.state;
  expect(state).toMatchObject({
    component: 'MemberCard', path: set.changes[0].element.source.instancePath, seq: expect.any(Number), session: expect.any(String),
  });
  expect(state.entries.length).toBeGreaterThan(0);
  const replay = Story.fromLog(MemberCard, state.entries, { path: state.path });
  expect(replay.divergence).toBeUndefined();
  expect(replay.props.member.slug).toBe('mina-rao');
  expect(set.changes[1].element.state).toMatchObject({ component: 'MemberPage' });

  const received = page.waitForEvent('download');
  await changes.getByRole('button', { name: 'Download' }).click();
  const download = await received;
  expect(download.suggestedFilename()).toMatch(/^field-quest-changes-\d{4}-\d{2}-\d{2}\.json$/);
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
  expect(exported.changes).toEqual(set.changes);

  // Choosing a change opens its page and selects its element.
  await changes.getByRole('button', { name: 'member-card (mina-rao)', exact: true }).click();
  await expect(page).toHaveURL(/path=%2Fmembers&|path=%2Fmembers$/);
  await expect(page.getByRole('navigation', { name: 'Element path' }).getByRole('button', { name: 'member-card (mina-rao)' })).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('textbox', { name: 'Padding top', exact: true })).toHaveValue('28px');
});

test('a preview with a scenario opens the same state in the board and in a fresh tab', async ({ page, context }) => {
  await page.goto(board);
  await page.getByLabel('Start from').selectOption({ label: 'Long member profile' });
  await expect(page).toHaveURL(/scenario=long-profile/);
  for (const variant of ['Pocket Atlas', 'Field Quest']) {
    await expect(frame(page, variant).getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();
  }

  const reopened = await context.newPage();
  await reopened.goto(page.url());
  await expect(frame(reopened, 'Field Quest').getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();

  const href = await page.getByRole('link', { name: 'Open in tab' }).last().getAttribute('href');
  const tab = await context.newPage();
  await tab.goto(href!);
  await expect(tab.getByRole('heading', { name: 'Mina Rao-Lindqvist Abernathy' })).toBeVisible();
});

test('a route that only some variants have gives them focus and puts the others on standby', async ({ page }) => {
  await page.goto('/review/?variants=pocket-atlas,reading-room&width=390&path=/');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  const readingRoom = page.locator('iframe[title="Reading Room at 390 px"]');
  await expect(readingRoom.contentFrame().getByRole('heading', { level: 1 })).toBeVisible();
  await expect(readingRoom.contentFrame().locator('#root')).toHaveAttribute('data-variant', 'reading-room');

  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Find members' }).click();
  await expect(pocketAtlas.getByRole('heading', { name: 'Member directory' })).toBeVisible();
  const standby = page.getByRole('note', { name: 'Reading Room standby' });
  await expect(standby).toContainText('Reading Room has no page for this route.');
  await expect(page.getByRole('status').first()).toContainText('focus: Pocket Atlas');
  // The board sends no navigation to a variant on standby.
  expect(await readingRoom.evaluate(node => (node as HTMLIFrameElement).contentWindow!.location.hash)).toBe('#/');

  await standby.getByRole('button', { name: 'Return all variants to /' }).click();
  await expect(standby).toBeHidden();
  await expect(pocketAtlas.getByRole('heading', { name: 'Member directory' })).toBeHidden();
});

test('a variant without the record for a shared route waits on standby', async ({ page }) => {
  await page.goto(board + '&path=/members/mina-rao');
  const fieldQuest = page.locator('iframe[title="Field Quest at 390 px"]');
  await expect(fieldQuest.contentFrame().getByRole('heading', { name: 'Mina Rao' })).toBeVisible();

  // Simulate a variant whose data has no record for this page.
  await fieldQuest.evaluate(node => {
    const doc = (node as HTMLIFrameElement).contentDocument!;
    const marker = doc.createElement('div');
    marker.dataset.reviewId = 'not-found';
    marker.id = 'test-not-found';
    doc.querySelector('main')!.append(marker);
  });
  const standby = page.getByRole('note', { name: 'Field Quest standby' });
  await expect(standby).toContainText('Field Quest has no record for this page.');
  await expect(page.getByRole('status').first()).toContainText('focus: Pocket Atlas');

  await fieldQuest.evaluate(node => (node as HTMLIFrameElement).contentDocument!.getElementById('test-not-found')!.remove());
  await expect(standby).toBeHidden();
});

test('a redirect in a following variant does not move the leading variant', async ({ page }) => {
  await page.goto('/review/?variants=pocket-atlas,reading-room&width=390&path=/');
  const pocketAtlas = frame(page, 'Pocket Atlas');
  await pocketAtlas.getByRole('main').getByRole('link', { name: 'Read the book' }).first().click();
  await expect(page).toHaveURL(/path=%2Fbook/);
  // Reading Room redirects /book to its contents page. Pocket Atlas stays on /book.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/path=%2Fbook/);
  expect(await page.locator('iframe[title="Pocket Atlas at 390 px"]').evaluate(node => (node as HTMLIFrameElement).contentWindow!.location.hash)).toBe('#/book');
});

test('the Twitter profile variants can be compared and inspected', async ({ page }) => {
  await page.goto('/review/');
  await page.getByLabel('App').selectOption('Twitter profile');
  const profile = frame(page, 'Profile');
  await expect(profile.getByRole('heading', { name: 'Big Tech Club', exact: true })).toBeVisible();
  await expect(frame(page, 'Live Desk').locator('body')).not.toBeEmpty();

  await page.getByLabel('Start from').selectOption({ label: 'No posts' });
  await expect(page).toHaveURL(/scenario=empty-profile/);

  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Profile').getByRole('heading', { name: 'Big Tech Club', exact: true }).click({ force: true });
  await expect(page.getByLabel('Inspector')).toContainText('This element only');
  await page.getByRole('textbox', { name: 'Color', exact: true }).fill('rgb(200, 0, 0)');
  await expect.poll(() => style(frame(page, 'Profile'), 'h1, h2', 'color')).toBe('rgb(200, 0, 0)');
});

for (const width of [390, 1280]) {
  test(`the board has no horizontal overflow in a ${width} px window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/review/?variants=pocket-atlas,field-quest&width=1280');
    await expect(frame(page, 'Field Quest', 1280).getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('the inspector resolves member ownership again after a preview remount', async ({ page }) => {
  await page.goto(board + '&path=/members');
  const preview = (width: number) => page.locator(`iframe[title="Field Quest at ${width} px"]`);
  const select = async (width: number) => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await preview(width).contentFrame().locator(mina).click({ position: { x: 4, y: 4 }, force: true });
    await expect(page.getByLabel('Inspector')).toContainText('/MemberCard[mina-rao]');
    return preview(width).evaluate((element: HTMLIFrameElement) => element.contentWindow?.workspaceBridge?.root.session);
  };
  const first = await select(390);
  expect(first).toBeTruthy();
  await page.getByRole('button', { name: 'Tablet (768 px)' }).click();
  await waitForSettled(page);
  await expect(preview(390)).toHaveCount(0);
  const second = await select(768);
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
});

function queueCli<T>(baseURL: string, type: Operation['type'], input?: unknown, expectedExit = 0): T {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/review-queue.ts', type], {
    input: input === undefined ? undefined : JSON.stringify(input),
    env: { ...process.env, BIGTECHCLUB_REVIEW_URL: baseURL, NODE_NO_WARNINGS: '1' },
    encoding: 'utf8', timeout: 10_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(expectedExit);
  return JSON.parse(expectedExit ? result.stderr : result.stdout);
}

const fieldDirectory = '/club-web/?variant=field-quest#/members';
const atlasDirectory = '/club-web/#/members';
const draftGroup = 'Field Quest changes';
const fieldRequests = 'Field Quest requests';

async function phoneDraft(page: Page, value: string) {
  await selectCard(page, 'Field Quest');
  await page.getByLabel('Widths').selectOption({ label: 'Phone (≤ 480 px)' });
  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill(value);
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: draftGroup })).toContainText(value);
}

async function submitDraft(page: Page, revision: number) {
  const group = page.getByRole('region', { name: draftGroup });
  if (!await group.locator('details').evaluate(element => element.hasAttribute('open'))) await group.locator('summary').click();
  await page.getByRole('region', { name: draftGroup }).getByRole('button', { name: 'Submit change set' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status'))
    .toHaveText((revision > 1 ? `Request updated to revision ${revision}.` : 'Request submitted.') + ' See Requests below.');
  await expect(page.getByRole('region', { name: fieldRequests })).toContainText('queued');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
}

async function openRequest(page: Page, text: string) {
  const request = page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: text });
  await expect(request).toHaveCount(1);
  if (!await request.evaluate(element => element.hasAttribute('open'))) await request.locator('summary').click();
  return request;
}

async function expectInHistory(page: Page, text: string, status: string) {
  await expect(page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: text })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Request history' }).locator('details.request').filter({ hasText: text })).toContainText(status);
}

function trialCss(value: string) {
  return `@media (max-width: 480px) {
    .field-quest .member-card:has(a[href$="/mina-rao"]) { padding-top: ${value}; }
  }`;
}

async function readTarget(page: Page, change: RequestRecord['submission']['changes'][number]) {
  const target = page.locator(change.element.selector);
  await expect(target).toHaveCount(1);
  return target.evaluate((node, property) => {
    const bridge = window.workspaceBridge;
    return {
      owner: bridge?.ownerAt(bridge.root, node)?.path,
      computed: getComputedStyle(node).getPropertyValue(property),
      drafts: Boolean(document.getElementById('review-draft')),
    };
  }, change.style!.property);
}

test('the local queue moves a revised phone draft from board to CLI and back for verification', async ({ page, context, baseURL }, testInfo) => {
  const base = baseURL!;
  const desired = '29px';
  const ref = ({ id, revision }: RequestRecord) => ({ id, revision });
  await page.goto(board + '&path=/members');
  await phoneDraft(page, '27px');
  await submitDraft(page, 1);
  const [first] = queueCli<RequestRecord[]>(base, 'list');
  expect(first.submission.changes).toHaveLength(1);
  expect(first.submission.changes[0]).toMatchObject({
    url: fieldDirectory, theme: 'light', routeId: 'members', viewport: { width: 390, height: 844 },
    scope: { instances: 'one', media: '(max-width: 480px)' },
    element: { reviewKey: 'mina-rao', state: null },
  });
  expect(queueCli<RequestRecord>(base, 'submit', { submission: first.submission })).toEqual(first);
  const obsolete = queueCli<{ token: string }>(base, 'claim', { ref: ref(first) });

  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill(desired);
  await waitForSettled(page);
  await submitDraft(page, 2);
  const [current] = queueCli<RequestRecord[]>(base, 'list');
  expect(current).toMatchObject({ id: first.id, revision: 2 });
  const result = queueCli<{ error: string }>(base, 'report', {
    ref: ref(first), token: obsolete.token, report: { status: 'blocked', reason: 'Obsolete result.' },
  }, 1);
  expect(result.error).toContain('obsolete');
  const { token } = queueCli<{ token: string }>(base, 'claim', { ref: ref(current) });
  const [change] = current.submission.changes;
  expect(change.style?.after).toBe(desired);
  const property = change.style!.property;

  const checks = [
    { variant: 'field-quest', url: change.url, width: 390, height: 844, selector: mina, name: 'Target card' },
    { variant: 'field-quest', url: change.url, width: 390, height: 844, selector: luca, name: 'Adjacent card' },
    { variant: 'field-quest', url: change.url, width: 1280, height: 800, selector: mina, name: 'Target at desktop width' },
    { variant: 'pocket-atlas', url: atlasDirectory, width: 390, height: 844, selector: mina, name: 'Corresponding Pocket Atlas card' },
  ];
  const previews = await Promise.all(checks.map(async ({ variant, url, width, height, selector, name }, index) => {
    const preview = await context.newPage();
    await preview.setViewportSize({ width, height });
    await preview.goto(url);
    await waitForSettled(preview);
    const target = preview.locator(selector);
    const computed = () => target.evaluate((node, property) => getComputedStyle(node).getPropertyValue(property), property);
    const before = await computed();
    if (index === 0) {
      expect(await readTarget(preview, change)).toEqual({
        owner: change.element.source?.instancePath, computed: change.style!.before, drafts: false,
      });
    }
    await preview.addStyleTag({ content: trialCss(desired) });
    const after = await computed();
    expect(after).toBe(index === 0 ? desired : before);
    expect(await preview.locator('#review-draft').count()).toBe(0);
    await preview.close();
    return { variant, url, observation: `${name} at ${width} px: ${before} → ${after}` };
  }));

  const evidence = { commit: current.submission.baseCommit, previews, test: 'Automated trial with a disposable CSS fixture.' };
  const report = queueCli<RequestRecord>(base, 'report', { ref: ref(current), token, report: { status: 'applied', evidence } });
  expect(report.status).toBe('applied');
  const evidencePath = testInfo.outputPath('trial-evidence.json');
  await writeFile(evidencePath, JSON.stringify({ request: ref(current), evidence }, null, 2));
  await testInfo.attach('trial-evidence', { path: evidencePath, contentType: 'application/json' });

  // The board receives the agent's report without a refresh control.
  await expect(page.getByRole('button', { name: 'Refresh requests' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: '29px' }))
    .toContainText('ready to verify');
  await waitForSettled(page);
  const history = await openRequest(page, '29px');
  await expect(history).toContainText('ready to verify');
  await expect(history).toContainText('390 px');
  await expect(history).not.toContainText(evidence.commit);
  await expect(page.getByLabel('Show changes in previews')).toHaveCount(0);
  expect(await style(frame(page, 'Field Quest'), mina, property)).toBe(change.style!.before);
  await expect(history.getByRole('button', { name: 'Verify result' })).toBeEnabled();

  const fieldFrame = page.frames().find(frame => frame.url().includes('variant=field-quest'))!;
  await fieldFrame.addStyleTag({ content: trialCss(desired) });
  expect(await style(frame(page, 'Field Quest'), mina, property)).toBe(desired);
  await history.getByRole('button', { name: 'Verify result' }).click();
  await waitForSettled(page);
  await expectInHistory(page, '29px', 'verified');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
  await page.reload();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
});

test('a note request shows its prompt and can be verified without a preview toggle', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  await page.getByLabel('Note').fill('Move the avatar above the name.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  await expect(page.getByLabel('Show changes in previews')).toHaveCount(0);
  await submitDraft(page, 1);
  const [request] = queueCli<RequestRecord[]>(baseURL!, 'list');
  const ref = { id: request.id, revision: request.revision };
  const { token } = queueCli<{ token: string }>(baseURL!, 'claim', { ref });
  queueCli(baseURL!, 'report', { ref, token, report: { status: 'applied', evidence: {
    commit: request.submission.baseCommit,
    test: 'Passed',
    previews: [{ variant: 'field-quest', url: fieldDirectory, observation: 'Checked.' }],
  } } });
  await expect(page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: 'Move the avatar' })).toContainText('ready to verify');
  await waitForSettled(page);
  const history = await openRequest(page, 'Move the avatar above the name.');
  await expect(history).toContainText('390 px');
  await expect(history.getByRole('button', { name: 'Verify result' })).toBeEnabled();
  await history.getByRole('button', { name: 'Verify result' }).click();
  await waitForSettled(page);
  await expectInHistory(page, 'Move the avatar above the name.', 'verified');
});

test('a stale request keeps its draft in Requests until the reviewer chooses Edit and resubmit', async ({ page, context, baseURL }) => {
  const base = baseURL!;
  await page.goto(board + '&path=/members');
  await phoneDraft(page, '33px');
  await submitDraft(page, 1);
  const { requests } = queueCli<QueueView>(base, 'history');
  const request = requests.find(record => record.status === 'queued' && record.submission.changes[0].style?.after === '33px')!;
  const ref = { id: request.id, revision: request.revision };
  const { token } = queueCli<{ token: string }>(base, 'claim', { ref });

  const [change] = request.submission.changes;
  const preview = await context.newPage();
  await preview.setViewportSize(change.viewport);
  await preview.goto(change.url);
  await waitForSettled(preview);
  await preview.addStyleTag({ content: trialCss('37px') });
  const observed = await readTarget(preview, change);
  expect(observed).toMatchObject({ owner: change.element.source?.instancePath, computed: '37px', drafts: false });
  expect(observed.computed).not.toBe(change.style!.before);
  await preview.close();

  const reason = `Computed value changed from ${change.style!.before} to ${observed.computed}.`;
  expect(queueCli<RequestRecord>(base, 'report', { ref, token, report: { status: 'stale', reason } })).toMatchObject({ status: 'stale' });
  await expect(page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: reason })).toContainText('stale');
  await waitForSettled(page);
  const history = await openRequest(page, reason);
  await expect(history).toContainText('stale');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
  await history.getByRole('button', { name: 'Edit and resubmit' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: draftGroup })).toContainText('33px');
  await submitDraft(page, 2);
  await expect(page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: '33px' }))
    .toContainText('queued');
});

test('both Field Quest trail links can be selected and submitted as one scope', async ({ page, context, baseURL }) => {
  await page.goto(board);
  const fieldQuest = frame(page, 'Field Quest');
  const trails = fieldQuest.locator('.quest-trails > a');
  const book = trails.filter({ hasText: 'Read the book' });
  const members = trails.filter({ hasText: 'Find members' });
  await expect(trails).toHaveCount(2);

  await page.getByRole('button', { name: 'Select element' }).click();
  await members.click({ position: { x: 5, y: 5 }, force: true });
  await waitForSettled(page);
  await expect(members).toHaveAttribute('data-review-selected', '');
  await expect(book).not.toHaveAttribute('data-review-selected', '');

  await page.getByRole('radio', { name: 'Every trail-link in Field Quest' }).check();
  await waitForSettled(page);
  await expect(page.getByLabel('Inspector')).toContainText('2 matching elements in this preview');
  await expect(fieldQuest.locator('[data-review-selected]')).toHaveCount(2);
  await expect(frame(page, 'Pocket Atlas').locator('[data-review-selected]')).toHaveCount(0);

  const note = 'Place the icon and heading on the same line in both links.';
  await page.getByLabel('Note').fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  await submitDraft(page, 1);
  const history = await openRequest(page, note);
  await expect(history).toContainText('trail-link (members) · queued');
  await expect(history.getByRole('listitem').filter({ hasText: note })).toContainText('every trail-link');
  const requests = queueCli<RequestRecord[]>(baseURL!, 'list');
  const request = requests.find(record => record.submission.changes.some(change => change.note === note));
  expect(request?.submission.changes).toEqual([expect.objectContaining({
    variant: 'field-quest',
    note,
    scope: { instances: 'all', media: '', interaction: 'base' },
    element: expect.objectContaining({ selector: '[data-review-id="trail-link"]' }),
  })]);

  const change = request!.submission.changes[0];
  const preview = await context.newPage();
  await preview.goto(change.url);
  await waitForSettled(preview);
  await expect(preview.locator(change.element.selector)).toHaveText([
    /Read the book/, /Find members/,
  ]);
  await preview.close();
});

test('Submit all sends one request per variant and empties Changes', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  const notes = { 'Field Quest': 'Batch note for Field Quest.', 'Pocket Atlas': 'Batch note for Pocket Atlas.' };
  for (const [variant, note] of Object.entries(notes)) {
    await selectCard(page, variant);
    await page.getByLabel('Note').fill(note);
    await page.getByRole('button', { name: 'Save note' }).click();
    await waitForSettled(page);
  }
  await page.getByRole('button', { name: 'Submit all (2 variants)' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status'))
    .toHaveText('2 requests submitted. See Requests below.');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
  await expect(page.getByRole('region', { name: 'Pocket Atlas changes' })).toBeHidden();
  await expect(page.getByRole('region', { name: fieldRequests })).toContainText(notes['Field Quest']);
  await expect(page.getByRole('region', { name: 'Pocket Atlas requests' })).toContainText(notes['Pocket Atlas']);
  const queued = queueCli<RequestRecord[]>(baseURL!, 'list').filter(request =>
    Object.values(notes).includes(request.submission.changes[0].note ?? ''));
  expect(queued.map(request => request.submission.variant).sort()).toEqual(['field-quest', 'pocket-atlas']);
});

test('a blocked request can be withdrawn to History without returning to Changes', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  await selectCard(page, 'Field Quest');
  const note = 'How should the inspector show hover state?';
  await page.getByLabel('Note').fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  await submitDraft(page, 1);
  const request = queueCli<RequestRecord[]>(baseURL!, 'list').find(record => record.submission.changes[0].note === note)!;
  const ref = { id: request.id, revision: request.revision };
  const { token } = queueCli<{ token: string }>(baseURL!, 'claim', { ref });
  queueCli(baseURL!, 'report', { ref, token, report: { status: 'blocked', reason: 'This is a review board question.' } });
  const row = page.getByRole('region', { name: fieldRequests }).locator('details.request').filter({ hasText: note });
  await expect(row).toContainText('blocked');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
  const opened = await openRequest(page, note);
  await opened.getByRole('button', { name: 'Withdraw' }).click();
  await waitForSettled(page);
  await expectInHistory(page, note, 'withdrawn');
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
  await page.reload();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: draftGroup })).toBeHidden();
});

test('Base and Hover drafts of one property stay separate, go into one request, and reopen in their state', async ({ page, baseURL }) => {
  const layered = board + '&inspector=layered&layer=6';
  await page.goto(layered);
  const atlas = frame(page, 'Pocket Atlas');
  const button = atlas.getByRole('link', { name: 'Explore the landscape' });
  const background = () => button.evaluate(node => getComputedStyle(node).backgroundColor);
  const realHover = () => button.evaluate(node => node.matches(':hover'));
  // Turn off transitions in the preview, so each value is final when the test reads it.
  await atlas.locator('body').evaluate(body => {
    const still = body.ownerDocument.createElement('style');
    still.textContent = '*, *::before, *::after { transition: none !important; }';
    body.ownerDocument.head.append(still);
  });
  await button.hover();
  const hovered = await background();
  expect(hovered).not.toBe('rgba(0, 0, 0, 0)');
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');

  await page.getByRole('button', { name: 'Select element' }).click();
  await button.click({ force: true });
  await waitForSettled(page);
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const states = inspector.getByRole('group', { name: 'State' });
  const fill = inspector.getByRole('region', { name: 'Fill' });
  await expect(states.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByRole('button', { name: 'Add fill' })).toBeVisible();

  // The forced Hover shows the same fill as a real pointer hover.
  await states.getByRole('button', { name: 'Hover' }).click();
  await waitForSettled(page);
  expect(await realHover()).toBe(false);
  expect(await background()).toBe(hovered);
  await fill.getByLabel('Fill color').fill('#ff0000');
  await waitForSettled(page);
  await expect.poll(background).toBe('rgb(255, 0, 0)');

  await states.getByRole('button', { name: 'Base' }).click();
  await waitForSettled(page);
  await expect.poll(background).toBe('rgba(0, 0, 0, 0)');
  await fill.getByRole('button', { name: 'Add fill' }).click();
  await waitForSettled(page);
  await expect.poll(background).toBe('rgb(255, 255, 255)');

  const drafts = page.getByRole('region', { name: 'Pocket Atlas changes' });
  await expect(drafts.locator('li')).toHaveCount(2);
  await expect(drafts.locator('li').filter({ hasText: 'hover' })).toContainText('#ff0000');
  await button.hover();
  await expect.poll(background).toBe('rgb(255, 0, 0)');
  await page.mouse.move(0, 0);
  await expect.poll(background).toBe('rgb(255, 255, 255)');

  await drafts.locator('summary').click();
  await drafts.getByRole('button', { name: 'Submit change set' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Pocket Atlas requests' })).toContainText('queued');
  const request = queueCli<RequestRecord[]>(baseURL!, 'list').find(record => record.submission.variant === 'pocket-atlas')!;
  const recorded = Object.fromEntries(request.submission.changes.map(change => [change.scope.interaction, change.style]));
  expect(recorded).toEqual({
    base: { property: 'background-color', before: 'rgba(0, 0, 0, 0)', after: '#ffffff' },
    hover: { property: 'background-color', before: hovered, after: '#ff0000' },
  });
  const ref = { id: request.id, revision: request.revision };
  const { token } = queueCli<{ token: string }>(baseURL!, 'claim', { ref });
  queueCli(baseURL!, 'report', { ref, token, report: { status: 'blocked', reason: 'Reopen test.' } });

  // A new board session has no local drafts. Edit and resubmit brings both changes back with their states.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForSettled(page);
  await expect(drafts).toBeHidden();
  const blocked = page.getByRole('region', { name: 'Pocket Atlas requests' }).locator('details.request').filter({ hasText: 'blocked' });
  await blocked.locator('summary').click();
  await blocked.getByRole('button', { name: 'Edit and resubmit' }).click();
  await waitForSettled(page);
  await expect(drafts.locator('li')).toHaveCount(2);
  if (!await drafts.locator('details').evaluate(element => element.hasAttribute('open'))) await drafts.locator('summary').click();
  await drafts.locator('li').filter({ hasText: 'hover' }).getByRole('button', { name: 'main › a.button', exact: true }).click();
  await waitForSettled(page);
  await expect(states.getByRole('button', { name: 'Hover' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByLabel('Fill color')).toHaveValue('#ff0000');
  await expect.poll(background).toBe('rgb(255, 0, 0)');
  await drafts.locator('li').filter({ hasNotText: 'hover' }).getByRole('button', { name: 'main › a.button', exact: true }).click();
  await waitForSettled(page);
  await expect(states.getByRole('button', { name: 'Base' })).toHaveAttribute('aria-pressed', 'true');
  await expect(fill.getByLabel('Fill color')).toHaveValue('#ffffff');
  await expect.poll(background).toBe('rgb(255, 255, 255)');
  queueCli(baseURL!, 'withdraw', { ref });
});

test('an element in the Archive tab records its declared state, reopens it, and reports a missing tab', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/live&inspector=layered&layer=6');
  const atlas = frame(page, 'Pocket Atlas');
  const tabs = atlas.getByRole('tablist', { name: defaultCopy.liveTabsLabel });
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const shownIn = inspector.locator('.component-state');
  const archiveHeading = atlas.getByRole('tabpanel', { name: tabName('archive') }).getByRole('heading', { level: 2 }).first();
  const pick = async (target: ReturnType<FrameLocator['getByRole']>) => {
    await page.getByRole('button', { name: 'Select element' }).click();
    await target.click({ force: true });
    await waitForSettled(page);
  };

  // Mouse: the reviewer opens Archive in the preview, then selects an element in its panel.
  await tabs.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  await pick(archiveHeading);
  await expect(shownIn).toHaveText('Shows in Archive tab');
  // The page heading outside the tabs shows without a component state.
  await pick(atlas.getByRole('heading', { level: 1 }));
  await expect(shownIn).toHaveCount(0);

  // Keyboard: return to Live, select in its panel, then open Archive again.
  await tabs.getByRole('tab', { name: tabName('archive') }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('live') })).toHaveAttribute('aria-selected', 'true');
  await pick(atlas.getByRole('tabpanel', { name: tabName('live') }).getByRole('heading', { level: 2 }).first());
  await expect(shownIn).toHaveText('Shows in Live tab');
  await tabs.getByRole('tab', { name: tabName('live') }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await pick(archiveHeading);
  await expect(shownIn).toHaveText('Shows in Archive tab');

  await inspector.getByLabel('Text color').fill('#ff0000');
  await waitForSettled(page);
  const color = () => archiveHeading.evaluate(node => getComputedStyle(node).color);
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  const drafts = page.getByRole('region', { name: 'Pocket Atlas changes' });
  await expect(drafts.locator('li')).toHaveCount(1);
  await expect(drafts.locator('li')).toContainText('Archive tab');

  await drafts.locator('summary').click();
  await drafts.getByRole('button', { name: 'Submit change set' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Pocket Atlas requests' })).toContainText('queued');
  const request = queueCli<RequestRecord[]>(baseURL!, 'list').find(record => record.submission.variant === 'pocket-atlas')!;
  expect(request.submission.changes[0].action).toEqual(programActions[2]);
  const ref = { id: request.id, revision: request.revision };
  const { token } = queueCli<{ token: string }>(baseURL!, 'claim', { ref });
  queueCli(baseURL!, 'report', { ref, token, report: { status: 'blocked', reason: 'Reopen test.' } });

  // A new board session starts on the Live tab. Opening the change opens Archive before it selects the heading.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('live') })).toHaveAttribute('aria-selected', 'true');
  const blocked = page.getByRole('region', { name: 'Pocket Atlas requests' }).locator('details.request').filter({ hasText: 'blocked' });
  await blocked.locator('summary').click();
  await blocked.getByRole('button', { name: 'Edit and resubmit' }).click();
  await waitForSettled(page);
  if (!await drafts.locator('details').evaluate(element => element.hasAttribute('open'))) await drafts.locator('summary').click();
  await drafts.locator('li').getByRole('button', { name: 'main › h2', exact: true }).click();
  await waitForSettled(page);
  await expect(tabs.getByRole('tab', { name: tabName('archive') })).toHaveAttribute('aria-selected', 'true');
  await expect(shownIn).toHaveText('Shows in Archive tab');
  await expect.poll(color).toBe('rgb(255, 0, 0)');
  queueCli(baseURL!, 'withdraw', { ref });

  // A change whose declared state is gone fails with a message instead of selecting a hidden element.
  await page.evaluate(() => {
    const [change] = JSON.parse(localStorage.getItem('review-board:changes')!);
    change.action = { id: 'program.gone', label: 'Gone tab', step: { ...change.action.step, tab: 'Gone' } };
    localStorage.setItem('review-board:changes', JSON.stringify([change]));
  });
  await page.reload();
  await waitForSettled(page);
  if (!await drafts.locator('details').evaluate(element => element.hasAttribute('open'))) await drafts.locator('summary').click();
  await drafts.locator('li').getByRole('button', { name: 'main › h2', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status'))
    .toHaveText('The Gone tab of this change could not be opened. The page may have changed.', { timeout: 10_000 });
  await expect(shownIn).toHaveCount(0);
});

test('an agent can repeat a declared state step on the plain preview with accessible roles', async ({ page }) => {
  await page.goto('/club-web/#/live');
  const { step } = programActions.find(action => action.id === 'program.archive')!;
  const tab = page.getByRole('tablist', { name: step.list }).getByRole('tab', { name: step.tab });
  await tab.click();
  await waitForSettled(page);
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: step.tab }).getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('Request change saves the note and requests every change to the selected element in one step', async ({ page, baseURL }) => {
  await page.goto(board + '&path=/members');
  // A change to another element stays a draft.
  await selectCard(page, 'Field Quest', luca);
  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('31px');
  await waitForSettled(page);
  await selectCard(page, 'Field Quest');
  await page.getByRole('textbox', { name: 'Padding top', exact: true }).fill('33px');
  await waitForSettled(page);
  const note = 'Make this card feel lighter.';
  await page.getByLabel('Note').fill(note);
  await page.getByRole('button', { name: 'Request change' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Changes', exact: true }).getByRole('status'))
    .toHaveText('Request submitted. See Requests below.');
  const request = queueCli<RequestRecord[]>(baseURL!, 'list').find(record => record.submission.changes.some(change => change.note === note))!;
  expect(request.submission.changes.map(change => change.note ?? change.style?.after).sort()).toEqual(['33px', note].sort());
  await expect(page.getByRole('region', { name: draftGroup }).locator('li')).toHaveCount(1);
  await expect(page.getByRole('region', { name: draftGroup })).toContainText('31px');

  // The request waits until the reviewer sends the waiting requests to the agent as one batch.
  const send = page.getByRole('button', { name: 'Send to agent' });
  await send.click();
  await waitForSettled(page);
  await expect(page.getByRole('region', { name: 'Requests' }).getByText(/^Sent \d+ requests? to the agent as one batch\.$/)).toBeVisible();
  await expect(send).toHaveCount(0);
  queueCli(baseURL!, 'withdraw', { ref: { id: request.id, revision: request.revision } });
});

test('the Text field drafts one change per selected variant, and Changes shows how the source changes', async ({ page }) => {
  await page.goto(board + '&path=/live&inspector=layered&layer=1');
  const atlas = frame(page, 'Pocket Atlas');
  const quest = frame(page, 'Field Quest');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  // The first archive entry's details line is a template string, so it is never a string literal in source.
  const details = (variant: FrameLocator) => variant.locator('.archive-item p.fine').first();
  for (const variant of [atlas, quest]) await variant.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  const source = { atlas: await details(atlas).textContent(), quest: await details(quest).textContent() };
  const draft = `${source.atlas} (draft)`;
  await page.getByRole('button', { name: 'Select element' }).click();
  await details(atlas).click({ force: true });
  await waitForSettled(page);

  const text = inspector.getByRole('textbox', { name: 'Text' });
  await expect(text).toHaveValue(source.atlas!);
  await text.fill(draft);
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(draft);
  await expect(details(quest)).toHaveText(source.quest!);

  // The draft stays when the page renders again.
  await atlas.getByRole('tab', { name: tabName('live') }).click();
  await atlas.getByRole('tab', { name: tabName('archive') }).click();
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(draft);

  // Changes asks the queue where the text is. A template string can only be requested.
  const group = changes.getByRole('group', { name: `Text ${source.atlas}` });
  await expect(group).toContainText('Needs an agent');
  await expect(group).toContainText('not a string literal');
  await expect(group.getByRole('button', { name: 'Request change' })).toBeVisible();

  // All variants selects the matching element in the other preview, and it gets the same draft.
  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Field Quest' })).toContainText('selected');
  await expect(details(quest)).toHaveText(draft);
  await expect(changes.getByRole('group', { name: `Text ${source.atlas}` })).toContainText('Field Quest and Pocket Atlas');

  // Turning drafts off shows the source text.
  await page.getByLabel('Show changes in previews').uncheck();
  await waitForSettled(page);
  await expect(details(atlas)).toHaveText(source.atlas!);
  await expect(details(quest)).toHaveText(source.quest!);
});

test('All variants finds the same text in a variant with another structure, and a shared text saves as one edit', async ({ page }) => {
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book&inspector=layered&layer=1');
  const quest = frame(page, 'Field Quest');
  const room = frame(page, 'Reading Room');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  const intro = (await quest.locator('.page-heading p.intro').first().textContent())!;
  await page.getByRole('button', { name: 'Select element' }).click();
  await quest.locator('.page-heading p.intro').first().click({ force: true });
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Reading Room' })).toContainText('click to select here too');

  await inspector.getByRole('button', { name: 'All variants' }).click();
  await waitForSettled(page);
  for (const name of ['Pocket Atlas', 'Reading Room']) await expect(page.locator('figcaption').filter({ hasText: name })).toContainText('selected');
  await expect(room.locator('[data-review-selected]')).toHaveText(intro);

  await inspector.getByRole('textbox', { name: 'Text' }).fill(`${intro} Today.`);
  await waitForSettled(page);
  await expect(room.locator('[data-review-selected]')).toHaveText(`${intro} Today.`);
  const group = changes.getByRole('group', { name: `Text ${intro}` });
  await expect(group).toContainText('Saves to src/data/fixtures/book.json. Changes Field Quest, Pocket Atlas, and Reading Room.');
  // The test queue checks the edit and stops before it makes a batch.
  await group.getByRole('button', { name: 'Save text' }).click();
  await waitForSettled(page);
  await expect(changes.getByRole('status')).toHaveText('The test queue does not make batches.');

  // One variant only: the shared file would also change the others, so an agent is the default.
  await group.getByRole('button', { name: `Remove text change ${intro}` }).click();
  await inspector.getByRole('button', { name: 'This variant' }).click();
  await inspector.getByRole('textbox', { name: 'Text' }).fill(`${intro} Now.`);
  await waitForSettled(page);
  await expect(group).toContainText('Needs an agent');
  await group.getByRole('button', { name: /^Edit the shared file instead \(also changes Pocket Atlas and Reading Room\)$/ }).click();
  await expect(group).toContainText('Also changes Pocket Atlas and Reading Room.');
  await expect(group.getByRole('button', { name: 'Save text' })).toBeVisible();
});

test('All variants shows some variants after a click in one other preview, and a second click selects all', async ({ page }) => {
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book&inspector=layered&layer=1');
  const intro = (variant: string) => frame(page, variant).locator('.page-heading p.intro').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: /^(All variants|Some variants selected\. Select all variants\.)$/ });
  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  await expect(all).toHaveAttribute('data-selection', 'this');

  await intro('Pocket Atlas').click({ force: true });
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Pocket Atlas' })).toContainText('selected');
  await expect(all).toHaveAttribute('data-selection', 'some');
  await expect(all).toHaveAccessibleName('Some variants selected. Select all variants.');
  await expect(all).toHaveAttribute('aria-pressed', 'mixed');
  const color = (property: string) => all.evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);
  await all.hover();
  await expect(inspector.locator('.tip-popup').filter({ hasText: 'Some variants selected. Select all variants.' })).toBeVisible();
  await expect.poll(() => color('color')).toBe('rgb(91, 143, 232)');

  await all.focus();
  await page.keyboard.press('Enter');
  await waitForSettled(page);
  await expect(page.locator('figcaption').filter({ hasText: 'Reading Room' })).toContainText('selected');
  await expect(all).toHaveAttribute('data-selection', 'all');
  await expect(all).toHaveAccessibleName('All variants');
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await expect.poll(() => color('background-color')).toBe('rgb(143, 182, 245)');
  await expect.poll(() => color('color')).toBe('rgb(58, 56, 66)');
});

test('Field list shows a partial variant selection with an orange outline', async ({ page }) => {
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book&inspector=fields');
  const intro = (variant: string) => frame(page, variant).locator('.page-heading p.intro').first();
  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  const all = page.getByRole('region', { name: 'Inspector' }).getByRole('button', { name: /^(All variants|Some variants selected\. Select all variants\.)$/ });
  const inactiveColor = await all.evaluate(node => getComputedStyle(node).color);
  await intro('Pocket Atlas').click({ force: true });
  await waitForSettled(page);
  await expect(all).toHaveAttribute('aria-pressed', 'mixed');
  await expect(all).toHaveCSS('border-top-color', 'rgb(228, 87, 46)');
  await expect(all).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(all).toHaveCSS('color', inactiveColor);
  await all.hover();
  await expect(all).toHaveCSS('color', inactiveColor);
  await all.click();
  await waitForSettled(page);
  await expect(all).toHaveAttribute('aria-pressed', 'true');
});

test('All variants is disabled when no other focused preview has a matching element', async ({ page }) => {
  await page.goto('/review/?variants=reading-room,field-quest,pocket-atlas&width=390&path=/book&inspector=layered&layer=1');
  const room = frame(page, 'Reading Room');
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: 'All variants' });
  for (const selector of ['.rr-overline', '.rr-overline', '.rr-edition span:first-child']) {
    await page.getByRole('button', { name: 'Select element' }).click();
    await room.locator(selector).click({ force: true });
    await waitForSettled(page);
    await expect(page.locator('figcaption').filter({ hasText: 'Field Quest' })).toContainText('no matching element');
    await expect(page.locator('figcaption').filter({ hasText: 'Pocket Atlas' })).toContainText('no matching element');
    await expect(all).toBeDisabled();
    await expect(all).toHaveAccessibleDescription('No other variants found.');
    await expect(all.locator('..')).toHaveAttribute('title', 'No other variants found.');
  }
  await page.getByRole('button', { name: 'Select element' }).click();
  await room.locator('.rr-book-intro > p').click({ force: true });
  await waitForSettled(page);
  await expect(all).toBeEnabled();
});

test('All variants is disabled with one focused variant', async ({ page }) => {
  await page.goto('/review/?variants=reading-room&width=390&path=/book&inspector=layered&layer=1');
  await page.getByRole('button', { name: 'Select element' }).click();
  await frame(page, 'Reading Room').locator('.rr-book-intro > p').click({ force: true });
  await waitForSettled(page);
  await expect(page.getByRole('button', { name: 'All variants' })).toBeDisabled();
});

test('variant selection follows a Quint-generated action trace', async ({ page }) => {
  const trace: Array<{ action: string; scope: 'this' | 'some' | 'all'; selected: string[] }> = JSON.parse(
    await readFile('specs/traces/variant-selection.json', 'utf8'),
  );
  await page.goto('/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book&inspector=layered&layer=1');
  const intro = (variant: string) => frame(page, variant).locator('.page-heading p.intro').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const all = inspector.getByRole('button', { name: /^(All variants|Some variants selected\. Select all variants\.)$/ });
  await page.getByRole('button', { name: 'Select element' }).click();
  for (const step of trace) {
    if (step.action === 'init') await intro('Field Quest').click({ force: true });
    else if (step.action === 'toggleSecond') await intro('Pocket Atlas').click({ force: true });
    else if (step.action === 'toggleThird') await frame(page, 'Reading Room').locator('.rr-book-intro > p').first().click({ force: true });
    else if (step.action === 'selectAll') await all.click();
    else if (step.action === 'selectOne') await inspector.getByRole('button', { name: 'This variant' }).click();
    else throw new Error(`Unknown model action: ${step.action}`);
    await waitForSettled(page);
    await expect(all).toHaveAttribute('data-selection', step.scope);
    await expect(all).toHaveAttribute('aria-pressed', { this: 'false', some: 'mixed', all: 'true' }[step.scope]!);
    for (const [id, variant] of [['second', 'Pocket Atlas'], ['third', 'Reading Room']]) {
      const caption = page.locator('figcaption').filter({ hasText: variant });
      if (step.selected.includes(id)) await expect(caption).toContainText('selected');
      else await expect(caption).not.toContainText('selected');
    }
  }
});

test('Cmd/Ctrl+Shift+C toggles Select element, and Escape ends it, on the board and inside a preview', async ({ page }) => {
  await page.goto(board + '&path=/live');
  await waitForSettled(page);
  // The button's name changes while picking, so find it by its shortcut.
  const button = page.locator('button[aria-keyshortcuts]');
  await page.keyboard.press('ControlOrMeta+Shift+C');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-pressed', 'false');

  // Inside a preview: focus a control in the page, then use the same keys.
  await frame(page, 'Pocket Atlas').getByRole('tab', { name: tabName('live') }).focus();
  await page.keyboard.press('ControlOrMeta+Shift+C');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(button).toHaveAttribute('aria-pressed', 'false');
});
