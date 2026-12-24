import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function saveShot(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
  await page.screenshot({ path: `${artifacts}/feedback-${testInfo.project.name}-${name}.png` });
}

async function openPhoneFeedback(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
}

test('feedback button is reachable from welcome, home, and settings', async ({ page }, testInfo) => {
  const phone = testInfo.project.name.includes('iphone');
  await page.goto('/homebook-prototype/');
  if (phone) {
    await expect(page.getByTestId('app-feedback-button')).toBeHidden();
  } else {
    const welcomeFeedback = page.getByTestId('app-feedback-button');
    await expect(welcomeFeedback).toBeVisible();
    await expect(welcomeFeedback).toHaveText('Feedback');
    await welcomeFeedback.click();
    await expect(page.getByTestId('feedback-page')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send Feedback to Team' })).toBeVisible();
    await saveShot(page, testInfo, 'welcome-composer');
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page.getByTestId('feedback-page')).toHaveCount(0);
  }
  await saveShot(page, testInfo, 'welcome');

  await openDemo(page);
  if (phone) {
    await expect(page.getByTestId('app-feedback-button')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Demo', exact: true })).toBeVisible();
    await openPhoneFeedback(page);
  } else {
    const homeFeedback = page.getByTestId('app-feedback-button');
    await expect(homeFeedback).toBeVisible();
    await expect(homeFeedback).toHaveText('Feedback');
    await expect(page.getByRole('button', { name: 'Feedback', exact: true }).first()).toBeVisible();
    await homeFeedback.click();
  }
  await saveShot(page, testInfo, 'home');

  const composer = page.getByTestId('feedback-page');
  await expect(composer).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Send Feedback to Team' })).toBeVisible();
  await saveShot(page, testInfo, 'home-composer');
  await composer.getByRole('link', { name: 'Back' }).click();

  if (phone) await page.goto('/homebook-prototype/#/settings');
  else await page.locator('.topbar').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-page')).toBeVisible();
  if (phone) await expect(page.getByTestId('app-feedback-button')).toBeHidden();
  else await expect(page.getByTestId('app-feedback-button')).toBeVisible();
  const settingsFeedback = page.getByTestId('settings-feedback');
  await expect(settingsFeedback).toBeVisible();
  await settingsFeedback.scrollIntoViewIfNeeded();
  if (phone) {
    const buttonBox = await settingsFeedback.boundingBox();
    expect(buttonBox).toBeTruthy();
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(844);
    const settingsLines = await settingsFeedback.getByText('Open').evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      const tops = [...range.getClientRects()]
        .filter((rect) => rect.width > 0 && rect.height > 0)
        .map((rect) => Math.round(rect.top));
      return new Set(tops).size;
    });
    expect(settingsLines).toBe(1);
  }
  await settingsFeedback.click();
  await expect(page.getByTestId('feedback-page')).toBeVisible();
  await saveShot(page, testInfo, 'settings-composer');
});

test('feedback composer submits through the review queue', async ({ page }, testInfo) => {
  await openDemo(page);
  if (testInfo.project.name.includes('iphone')) await openPhoneFeedback(page);
  else await page.getByTestId('app-feedback-button').click();
  const composer = page.getByTestId('feedback-page');
  await expect(composer).toBeVisible();
  await composer.getByLabel('Feedback').fill('Feedback button restore check from Playwright.');
  await composer.getByRole('button', { name: 'Send Feedback to Team' }).click();
  await expect(composer.getByRole('status')).toContainText(/Thanks! Your feedback has been submitted to Homebook's review queue\.|Queued, will send/);
  await saveShot(page, testInfo, 'submitted');
});
