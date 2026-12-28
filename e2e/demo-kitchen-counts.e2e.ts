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

async function kitchenHomepageCount(page: import('@playwright/test').Page): Promise<number> {
  await page.goto('/homebook-prototype/#/house');
  const label = await page.getByTestId('note-count-room-kitchen').innerText();
  return Number.parseInt(label, 10);
}

async function kitchenCardCount(page: import('@playwright/test').Page): Promise<number> {
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByText('Espresso Machine Descale')).toHaveCount(0);
  await expect(page.getByText('Trash & Compost Bins')).toHaveCount(0);
  return page.getByTestId('scoped-note').count();
}

test('demo Kitchen homepage counts match Kitchen cards for owner and providers', async ({ page }, testInfo) => {
  await openDemo(page);

  const ownerHome = await kitchenHomepageCount(page);
  expect(await kitchenCardCount(page)).toBe(ownerHome);

  await switchPersona(page, testInfo, 'Maria Alvarez');
  const mariaHome = await kitchenHomepageCount(page);
  expect(await kitchenCardCount(page)).toBe(mariaHome);

  await switchPersona(page, testInfo, 'Lena Petrov');
  const lenaHome = await kitchenHomepageCount(page);
  expect(lenaHome).toBe(0);
  expect(await kitchenCardCount(page)).toBe(0);

  await switchPersona(page, testInfo, 'Jordan Hale');
  const jordanHome = await kitchenHomepageCount(page);
  expect(jordanHome).toBe(0);
  expect(await kitchenCardCount(page)).toBe(0);
});
