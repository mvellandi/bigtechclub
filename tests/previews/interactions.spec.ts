import { expect, test } from '../support/browser';

test('mobile menu traps focus and returns focus to its trigger', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/club-web/');
  const trigger = page.getByRole('button', { name: 'Open navigation' });
  await trigger.focus();
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Where to next?' });
  const close = dialog.getByRole('button', { name: 'Close navigation' });
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link', { name: 'Contribute' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole('link', { name: 'Members' }).click();
  await expect(page.getByRole('heading', { name: 'Member directory' })).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('directory filters keep URL state and member links restore it', async ({ page }) => {
  await page.goto('/club-web/#/members');
  const location = page.getByRole('combobox', { name: 'Location or region' });
  await location.press('ArrowDown');
  await page.getByRole('option', { name: 'Berlin', exact: true }).click();
  await expect(page).toHaveURL(/#\/members\?place=Berlin$/);
  await expect(page.getByRole('main').getByRole('status')).toHaveText('2 members');
  await page.getByRole('link', { name: 'Mina Rao', exact: true }).click();
  await expect(page).toHaveURL(/#\/members\/mina-rao\?place=Berlin$/);
  await page.getByRole('link', { name: 'Member directory', exact: true }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText('2 members');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Mina Rao', exact: true })).toBeVisible();
  await page.goForward();
  await expect(location).toHaveText('Berlin');
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page).toHaveURL(/#\/members$/);
});

test('chapter search scrolls to the section and the quiz supports completing and resetting', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/club-web/#/book/frame?section=quiz-heading');
  const heading = page.getByRole('heading', { name: 'Check your understanding' });
  await expect(heading).toBeFocused();
  const quiz = page.locator('.quiz');
  const count = await quiz.getByText('Question 1 of').textContent();
  const questions = Number(count?.split(' of ')[1]);
  expect(questions).toBeGreaterThan(0);
  for (let index = 0; index < questions; index++) {
    await quiz.getByRole('radio').first().check();
    await quiz.getByRole('button', { name: 'Check answer' }).click();
    const next = quiz.getByRole('button', { name: /Next question|See results/ });
    await expect(next).toBeFocused();
    await next.press('Enter');
  }
  await expect(quiz.getByRole('heading', { level: 3 })).toBeFocused();
  await quiz.getByRole('button', { name: 'Try again' }).click();
  await expect(quiz.getByText(`Question 1 of ${questions}`)).toBeFocused();
});

test('theme choices persist and system mode follows the browser preference', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/club-web/');
  await page.getByRole('button', { name: 'Dark color mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Dark color mode' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'System color mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('live tabs, local chat, the demo player, and the contribution preview work', async ({ page }) => {
  await page.goto('/club-web/#/live');
  await page.getByRole('button', { name: 'Play demo' }).click();
  await expect(page.getByRole('button', { name: 'Pause demo' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Your demo message').fill('Can I see the evaluation set?');
  await page.getByRole('button', { name: 'Post locally' }).click();
  await expect(page.getByText('Can I see the evaluation set?')).toBeVisible();
  await expect(page.getByLabel('Your demo message')).toBeEmpty();

  await page.getByRole('tab', { name: 'Live', exact: true }).press('ArrowRight');
  const upcoming = page.getByRole('tab', { name: 'Upcoming' });
  await expect(upcoming).toBeFocused();
  await upcoming.press('ArrowRight');
  const archive = page.getByRole('tab', { name: 'Archive' });
  await expect(archive).toBeFocused();
  await archive.press('Enter');
  await page.getByRole('button', { name: 'Play recording' }).first().click();
  await expect(page.getByRole('button', { name: 'Play demo' })).toBeVisible();
  await upcoming.click();
  await page.getByRole('link', { name: 'Apply for a short contribution' }).click();
  await expect(page.getByRole('combobox', { name: 'Contribution format' })).toHaveText('Short interview or topic contribution');
  await page.getByLabel('Working title').fill('Measuring support quality');
  await page.getByLabel('What example would you bring?').fill('A sample evaluation.');
  await page.getByLabel('What should viewers take away?').fill('One metric to track.');
  await page.getByRole('button', { name: 'Preview application' }).click();
  await expect(page.getByRole('heading', { name: 'Measuring support quality' })).toBeFocused();
});

test('Twitter like state stays on the selected post', async ({ page }) => {
  await page.goto('/twitter/');
  const buttons = page.getByRole('button', { name: 'Like post' });
  const first = buttons.nth(0);
  const second = buttons.nth(1);
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Follow Big Tech Club' }).click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
});
