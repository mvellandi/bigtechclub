// Text batches against a temporary repository (tests/support/temporary-repository.ts): Save text makes a real
// candidate, Compare shows it next to the accepted base, and Verify commits it. The suite's own server uses the
// test queue, which makes no batches. No agent or model runs: a text batch needs neither.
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

  const batches = page.getByRole('region', { name: 'Text batches' });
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
