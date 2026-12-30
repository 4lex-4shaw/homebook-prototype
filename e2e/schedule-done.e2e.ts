import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Chelsea/ })).toBeVisible();
}

async function saveShot(page: import('@playwright/test').Page, name: string) {
  await page.screenshot({ path: `${artifacts}/${name}.png` });
}

async function assertNoDone(page: import('@playwright/test').Page) {
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
}

async function assertPhoneChrome(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo) {
  if (!testInfo.project.name.includes('iphone')) return;
  const nav = page.locator('.bottom-nav');
  await expect(nav).toBeVisible();
  const box = await nav.boundingBox();
  expect(box).toBeTruthy();
  expect(Math.abs((box!.y + box!.height) - 844)).toBeLessThanOrEqual(2);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
}

test('owner schedule saves a new event without a Done button', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await assertNoDone(page);
  await page.getByTestId('schedule-new-event').click();
  await expect(page.getByTestId('appointment-form')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'New event' })).toBeVisible();
  await assertNoDone(page);
  await saveShot(page, `${testInfo.project.name}-owner-schedule-form`);

  const title = page.getByPlaceholder('Boiler check');
  await title.fill('Owner piano lesson');
  if (testInfo.project.name.includes('iphone')) {
    await title.focus();
    const field = await title.boundingBox();
    const nav = await page.locator('.bottom-nav').boundingBox();
    expect(field).toBeTruthy();
    if (nav) expect(field!.y + field!.height).toBeLessThanOrEqual(nav.y + 8);
  }
  await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('Bring the blue book');
  await page.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByText('Owner piano lesson')).toBeVisible();
  await expect(page.getByTestId('appointment-form')).toHaveCount(0);
  await assertPhoneChrome(page, testInfo);
  await saveShot(page, `${testInfo.project.name}-owner-schedule-saved`);

  await page.reload();
  await expect(page.getByText('Owner piano lesson')).toBeVisible();
  await assertNoDone(page);
});

test('typed schedule fields survive Close and reload', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/schedule');
  await page.getByTestId('schedule-new-event').click();
  await page.getByPlaceholder('Boiler check').fill('Filter change');
  await page.getByRole('textbox', { name: 'Notes', exact: true }).fill('16x25 filter');
  await page.getByTestId('appointment-form').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('appointment-form')).toHaveCount(0);

  await page.reload();
  await page.getByTestId('schedule-new-event').click();
  await expect(page.getByPlaceholder('Boiler check')).toHaveValue('Filter change');
  await expect(page.getByRole('textbox', { name: 'Notes', exact: true })).toHaveValue('16x25 filter');
  await assertNoDone(page);
  await saveShot(page, `${testInfo.project.name}-owner-schedule-draft`);
});

test('owner can edit one occurrence and the series without Done', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/schedule');
  await page.getByTestId('schedule-new-event').click();
  await page.getByPlaceholder('Boiler check').fill('Weekly piano');
  await page.getByLabel('Repeats').selectOption('weekly');
  await page.getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByText('Weekly piano').first()).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).first().click();
  await expect(page.getByTestId('edit-scope')).toBeVisible();
  await assertNoDone(page);
  await page.getByTestId('edit-this-event').click();
  await expect(page.getByTestId('occurrence-form')).toBeVisible();
  await assertNoDone(page);
  await page.getByLabel('Start').fill('14:00');
  await page.getByLabel('End').fill('15:00');
  await page.getByRole('button', { name: 'Save this event' }).click();
  await expect(page.getByTestId('occurrence-form')).toHaveCount(0);
  await saveShot(page, `${testInfo.project.name}-owner-this-event-saved`);

  await page.getByRole('button', { name: 'Edit' }).first().click();
  await page.getByTestId('edit-all-events').click();
  await expect(page.getByTestId('appointment-form')).toBeVisible();
  await assertNoDone(page);
  await page.getByPlaceholder('Boiler check').fill('Weekly piano series');
  await page.getByRole('button', { name: 'Save event' }).click();
  await expect(page.getByText('Weekly piano series').first()).toBeVisible();
  await assertPhoneChrome(page, testInfo);
  await saveShot(page, `${testInfo.project.name}-owner-series-saved`);
});

test('provider demo schedule has no Done button or New event form', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/');
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await page.getByRole('button', { name: 'Switch persona' }).click();
  await page.getByRole('button', { name: /Jordan Hale/ }).click();
  await expect(page.getByTestId('helper-hero')).toBeVisible();
  await page.goto('/homebook-prototype/#/sp/schedule');
  await expect(page.getByTestId('schedule-page')).toBeVisible();
  await assertNoDone(page);
  await expect(page.getByRole('button', { name: 'New event' })).toHaveCount(0);
  await assertPhoneChrome(page, testInfo);
  await saveShot(page, `${testInfo.project.name}-provider-schedule`);
});
