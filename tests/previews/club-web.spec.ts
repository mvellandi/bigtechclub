import { expect, test } from '../support/browser';

const variants = [
  { name: 'Pocket Atlas', entry: '/club-web/', memberCardRadius: '20px' },
  { name: 'Field Quest', entry: '/club-web/?variant=field-quest', memberCardRadius: '22.4px' },
];

for (const variant of variants) {
  test(`${variant.name} home page renders`, async ({ page }) => {
    await page.goto(variant.entry);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test(`${variant.name} directory filters members`, async ({ page }) => {
    await page.goto(variant.entry + '#/members?place=Berlin');
    await expect(page.getByRole('main').getByRole('status')).toHaveText('2 members');
    await expect(page.getByRole('link', { name: 'Mina Rao' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Luca Meyer' })).toBeVisible();
    const radii = await page.locator('.member-card').evaluateAll(cards => cards.map(card => getComputedStyle(card).borderRadius));
    expect(radii).toEqual([variant.memberCardRadius, variant.memberCardRadius]);
  });

  test(`${variant.name} directory shows an empty result`, async ({ page }) => {
    await page.goto(variant.entry + '#/members?place=Berlin&specialty=Retrieval');
    await expect(page.getByRole('heading', { name: 'No members on this trail' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('status')).toHaveText('0 members');
  });
}
