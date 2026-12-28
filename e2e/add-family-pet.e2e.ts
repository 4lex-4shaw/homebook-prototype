import { expect, test } from '@playwright/test';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Chelsea|Alex/ })).toBeVisible();
}

async function switchPersona(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
  if (testInfo.project.name.includes('desktop')) {
    const sidebar = page.locator('.sidebar').getByRole('button', { name: 'Switch persona' });
    if (await sidebar.count()) await sidebar.click();
    else await page.getByRole('button', { name: /Alex · Owner|Lena ·|Maria ·|Jordan ·/ }).click();
  } else {
    await page.goto('/homebook-prototype/#/');
    await page.getByRole('button', { name: 'Demo', exact: true }).click();
    await page.getByRole('button', { name: 'Switch persona' }).click();
  }
  await page.getByRole('button', { name: new RegExp(name) }).click();
}

test('Add Family/Pet opens a Family or Pets choice and updates Homebook lists', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('add-category-family-pets')).toHaveText('Add Family/Pet');
  await expect(page.getByRole('link', { name: 'Add Family', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Add Pet', exact: true })).toHaveCount(0);

  await page.getByTestId('add-category-family-pets').click();
  await expect(page.getByTestId('family-pets-choice-hint')).toBeVisible();
  await expect(page.getByTestId('note-group-family')).toBeVisible();
  await expect(page.getByTestId('note-group-pets')).toBeVisible();
  await expect(page.getByTestId('note-group-rooms_large_items')).toHaveCount(0);

  await page.getByTestId('note-group-family').click();
  await page.getByTestId('note-scope-select').selectOption('member:mem-leo');
  await page.getByLabel('Title').fill('Leo snack condensed');
  await page.getByLabel('Note', { exact: true }).fill('Nut-free snacks only.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Leo snack condensed').first()).toBeVisible();

  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('note-count-member-mem-leo')).toHaveText(/note/);
  await page.goto('/homebook-prototype/#/house?member=mem-leo');
  await expect(page.getByText('Leo snack condensed')).toBeVisible();

  await page.goto('/homebook-prototype/#/house');
  await page.getByTestId('add-category-family-pets').click();
  await page.getByTestId('note-group-pets').click();
  await page.getByTestId('note-scope-select').selectOption('member:mem-miso');
  await page.getByLabel('Title').fill('Miso harness condensed');
  await page.getByLabel('Note', { exact: true }).fill('Use the green harness.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Miso harness condensed').first()).toBeVisible();

  await page.goto('/homebook-prototype/#/house?member=mem-miso');
  await expect(page.getByText('Miso harness condensed')).toBeVisible();

  await switchPersona(page, testInfo, 'Maria Alvarez');
  await page.goto('/homebook-prototype/#/house');
  await expect(page.getByTestId('add-category-family-pets')).toHaveCount(0);
  await expect(page.getByTestId('homebook-group-family_pets')).toBeVisible();
});
