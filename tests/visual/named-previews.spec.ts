import { experiences } from '../../src/workspace/experiences.dev';
import { previewName } from '../../src/workspace/manifest';
import { expect, test, waitForSettled } from '../support/browser';

// Every named preview in the launcher, plus the states that full-page captures do not show:
// fixed-position popups and the phone navigation menu. Popup states use viewport screenshots.

// The canvas shows the same files (src/workspace/canvas/).
const snapshotName = (...parts: string[]) => previewName(...parts) + '.png';

for (const app of experiences) {
  for (const group of app.previews) {
    for (const link of group.links) {
      test([app.name, group.name, link.label].join(' / '), async ({ page }) => {
        test.info().annotations.push({ type: 'preview-url', description: link.href });
        await page.goto(link.href);
        await waitForSettled(page);
        await expect(page).toHaveScreenshot(snapshotName(app.name, group.name, link.label), { fullPage: true });
      });
    }
  }
}

for (const variant of [{ name: 'Pocket Atlas', query: '' }, { name: 'Field Quest', query: '?variant=field-quest' }]) {
  test(`${variant.name} directory filter open`, async ({ page }) => {
    test.info().annotations.push({ type: 'preview-url', description: `./club-web/${variant.query}#/members` });
    await page.goto(`./club-web/${variant.query}#/members`);
    await waitForSettled(page);
    await page.getByRole('combobox', { name: 'Location or region' }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await waitForSettled(page);
    await expect(page).toHaveScreenshot(snapshotName(variant.name, 'directory filter open'));
  });
}

test('Pocket Atlas navigation open', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'The navigation menu button exists only at phone width.');
  test.info().annotations.push({ type: 'preview-url', description: './club-web/' });
  await page.goto('./club-web/');
  await waitForSettled(page);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('dialog', { name: 'Where to next?' })).toBeVisible();
  await waitForSettled(page);
  await expect(page).toHaveScreenshot(snapshotName('Pocket Atlas', 'navigation open'));
});
