// Batches against a temporary repository (tests/support/temporary-repository.ts): Save text makes a real
// candidate, an agent batch gets a real worktree, Compare shows the candidate next to the accepted base, and Verify
// commits it. The suite's own server uses the test queue, which makes no candidates. No agent or model runs: the
// test plays the agent with queue operations and a file write.
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { sendQueueOperation } from '../../src/workspace/review/queue/client';
import type { AgentWork, QueueView } from '../../src/workspace/review/queue/protocol';
import { expect, test, waitForSettled } from '../support/browser';
import { temporaryRepository, type TemporaryRepository } from '../support/temporary-repository';

let repository: TemporaryRepository;
const port = Number(process.env.PREVIEW_PORT ?? '4174') + 100;

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.beforeAll(async () => { repository = await temporaryRepository(port); });
test.afterAll(async () => { await repository?.close(); });

test('Compare shows the candidate next to the accepted base, with drafts off, and Verify commits it', async ({ page }) => {
  await page.goto(`${repository.url}/review/?variants=field-quest,pocket-atlas,reading-room&width=390&path=/book&inspector=layered&layer=1`);
  const frame = (title: string) => page.frameLocator(`iframe[title="${title} at 390 px"]`);
  const intro = (title: string) => frame(title).locator('.page-heading p.intro').first();
  const inspector = page.getByRole('region', { name: 'Inspector' });
  const changes = page.getByRole('region', { name: 'Changes', exact: true });
  const before = (await intro('Field Quest').textContent())!;
  const after = `${before} Candidate.`;

  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  await inspector.getByRole('button', { name: 'All variants' }).click();
  await inspector.getByRole('textbox', { name: 'Text' }).fill(after);
  await waitForSettled(page);
  const group = changes.getByRole('group', { name: `Text ${before}` });
  await expect(group).toContainText('Saves to src/data/fixtures/book.json.');
  await group.getByRole('button', { name: 'Save text' }).click();
  await waitForSettled(page);

  const batches = page.getByRole('region', { name: 'Batches' });
  await batches.getByText(`Text · ${before}`).click();
  await expect(batches).toContainText('ready to verify');
  await batches.getByRole('button', { name: 'Compare' }).click();

  // The base pane comes from the checkout, and the candidate pane from the candidate's own server. Drafts are off,
  // so the base pane shows the accepted text although the draft is still in Changes.
  await expect(intro('Field Quest candidate')).toHaveText(after, { timeout: 60_000 });
  await expect(intro('Field Quest accepted')).toHaveText(before);
  await expect(page.locator('iframe[title="Field Quest candidate at 390 px"]')).toHaveAttribute('src', /^\/__candidate\/[^/]+\/club-web\//);
  await expect(page.locator('iframe[title="Pocket Atlas at 390 px"]')).toHaveCount(0);

  // The candidate edits the shared file, so another variant shows the change too.
  await page.getByRole('group', { name: 'Compare' }).getByLabel('Variant').selectOption({ label: 'Pocket Atlas' });
  await expect(intro('Pocket Atlas candidate')).toHaveText(after);
  await expect(intro('Pocket Atlas accepted')).toHaveText(before);
  expect(repository.git('log', '-1', '--format=%s')).toBe('Test base');

  // Verify commits the candidate. The comparison closes, and the variant frames show the new main.
  await batches.getByRole('button', { name: 'Verify and commit' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('group', { name: 'Compare' })).toHaveCount(0);
  await expect(intro('Field Quest')).toHaveText(after);
  expect(repository.git('log', '-1', '--format=%s')).toMatch(/^Review text \(field-quest, pocket-atlas, reading-room, shared\)/);
});

test('Watch shows an agent\'s worktree live; the report freezes it as the candidate, and Verify commits it', async ({ page }) => {
  await page.goto(`${repository.url}/review/?variants=field-quest,pocket-atlas&width=390&path=/book`);
  const frame = (title: string) => page.frameLocator(`iframe[title="${title} at 390 px"]`);
  const intro = (title: string) => frame(title).locator('.page-heading p.intro').first();
  const color = (title: string) => intro(title).evaluate(node => getComputedStyle(node).color);
  const note = 'Make the introduction red.';
  const stylesheet = 'src/club-web/variants/field-quest/field-quest.css';
  const rule = '\n.field-quest .page-heading p.intro { color: rgb(200, 0, 0); }\n';

  await page.getByRole('button', { name: 'Select element' }).click();
  await intro('Field Quest').click({ force: true });
  await waitForSettled(page);
  await page.getByLabel('Note').fill(note);
  await page.getByRole('button', { name: 'Save note' }).click();
  await waitForSettled(page);
  const drafts = page.getByRole('region', { name: 'Field Quest changes' });
  await drafts.locator('summary').click();
  await drafts.getByRole('button', { name: 'Submit change set' }).click();
  await waitForSettled(page);
  await page.getByRole('button', { name: 'Send to agent' }).click();
  await waitForSettled(page);
  const batches = page.getByRole('region', { name: 'Batches' });
  const batch = batches.locator('details.batch').filter({ hasText: note });
  await expect(batch).toContainText('Note · 1 request · queued');

  // The test plays the agent: it claims the batch and edits the stylesheet in the worktree that the queue made.
  const view = await sendQueueOperation(repository.url, { type: 'history' }) as QueueView;
  const queued = view.batches.find(entry => entry.kind === 'agent' && entry.status === 'queued')!;
  expect(queued.scope).toBe('variant/club-web/field-quest');
  const ref = { id: queued.id, revision: queued.revision };
  const work = await sendQueueOperation(repository.url, { type: 'claimBatch', ref, worker: 'test' }) as AgentWork;
  await expect(batch).toContainText('applying');
  await batch.locator('summary').first().click();
  await batch.getByRole('button', { name: 'Watch' }).click();
  await expect(intro('Field Quest candidate')).toBeVisible({ timeout: 60_000 });
  const before = await color('Field Quest accepted');
  expect(await color('Field Quest candidate')).toBe(before);

  // Each file the agent saves shows at once in the candidate pane. The main checkout does not change.
  appendFileSync(join(work.path, stylesheet), rule);
  await expect.poll(() => color('Field Quest candidate'), { timeout: 15_000 }).toBe('rgb(200, 0, 0)');
  expect(await color('Field Quest accepted')).toBe(before);
  expect(repository.git('status', '--porcelain')).toBe('');

  // The report freezes the worktree as the candidate. The pane switches to it.
  await sendQueueOperation(repository.url, { type: 'reportBatch', ref, token: work.token, note: 'The introduction is red.' });
  await expect(batch).toContainText('ready to verify');
  await expect(batch).toContainText('The introduction is red.');
  await expect(batch.getByRole('button', { name: 'Compare' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => color('Field Quest candidate').catch(() => ''), { timeout: 60_000 }).toBe('rgb(200, 0, 0)');

  await batch.getByRole('button', { name: 'Verify and commit' }).click();
  await waitForSettled(page);
  await expect(page.getByRole('group', { name: 'Compare' })).toHaveCount(0);
  expect(repository.git('log', '-1', '--format=%B')).toContain(`Review batch (note, variant/club-web/field-quest): 1 request for field-quest`);
  expect(repository.git('show', '--name-only', '--format=', 'HEAD')).toBe(stylesheet);
  await expect.poll(() => color('Field Quest'), { timeout: 15_000 }).toBe('rgb(200, 0, 0)');
});
