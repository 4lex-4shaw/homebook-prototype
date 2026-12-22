import { expect, test } from '@playwright/test';

test('voice capture stays inline on a new house note', async ({ page }) => {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await page.goto('/homebook-prototype/#/knowledge/new');
  await expect(page.getByLabel('Note', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dictate' })).toBeVisible();
  await expect(page.getByTestId('visible-to')).toBeVisible();
  await page.goto('/homebook-prototype/#/voice/sp-maria');
  await expect(page.getByLabel('Note', { exact: true })).toBeVisible();
});
