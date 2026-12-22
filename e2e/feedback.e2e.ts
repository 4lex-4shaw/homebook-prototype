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

async function feedbackLabelLines(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-testid="app-feedback-button"]');
    if (!button) return { lines: 0, overflow: true, text: '' };
    const range = document.createRange();
    range.selectNodeContents(button);
    const tops = [...range.getClientRects()]
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => rect.top)
      .sort((a, b) => a - b);
    let lines = 0;
    let last = Number.NEGATIVE_INFINITY;
    for (const top of tops) {
      if (top - last > 4) {
        lines += 1;
        last = top;
      }
    }
    return {
      lines,
      overflow: button.scrollWidth > button.clientWidth + 1,
      text: button.textContent?.trim() ?? '',
    };
  });
}

test('feedback button is reachable from welcome, home, and settings', async ({ page }, testInfo) => {
  await page.goto('/homebook-prototype/');
  const welcomeFeedback = page.getByTestId('app-feedback-button');
  await expect(welcomeFeedback).toBeVisible();
  await expect(welcomeFeedback).toHaveText('Feedback');
  if (testInfo.project.name.includes('iphone')) {
    const welcomeLabel = await feedbackLabelLines(page);
    expect(welcomeLabel.lines, welcomeLabel.text).toBe(1);
    expect(welcomeLabel.overflow).toBe(false);
  }
  await saveShot(page, testInfo, 'welcome');

  await welcomeFeedback.click();
  await expect(page.getByRole('dialog', { name: 'Feedback for the app' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send feedback' })).toBeVisible();
  await saveShot(page, testInfo, 'welcome-composer');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog', { name: 'Feedback for the app' })).toHaveCount(0);

  await openDemo(page);
  const homeFeedback = page.getByTestId('app-feedback-button');
  await expect(homeFeedback).toBeVisible();
  await expect(homeFeedback).toHaveText('Feedback');

  if (testInfo.project.name.includes('iphone')) {
    const homeLabel = await feedbackLabelLines(page);
    expect(homeLabel.lines, homeLabel.text).toBe(1);
    expect(homeLabel.overflow).toBe(false);
    const tab = await homeFeedback.boundingBox();
    const nav = await page.locator('.bottom-nav').boundingBox();
    expect(tab).toBeTruthy();
    expect(nav).toBeTruthy();
    expect(tab!.y + tab!.height).toBeLessThanOrEqual(nav!.y - 6);
    expect(tab!.x).toBeGreaterThanOrEqual(0);
    expect(tab!.x + tab!.width).toBeLessThanOrEqual(390);
  } else {
    await expect(page.getByRole('button', { name: 'Feedback', exact: true }).first()).toBeVisible();
  }
  await saveShot(page, testInfo, 'home');

  await homeFeedback.click();
  const composer = page.getByRole('dialog', { name: 'Feedback for the app' });
  await expect(composer).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Send feedback' })).toBeVisible();
  await saveShot(page, testInfo, 'home-composer');
  await composer.getByRole('button', { name: 'Close' }).click();

  if (testInfo.project.name.includes('iphone')) await page.goto('/homebook-prototype/#/settings');
  else await page.locator('.topbar').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-page')).toBeVisible();
  await expect(page.getByTestId('app-feedback-button')).toBeVisible();
  const settingsFeedback = page.getByTestId('settings-feedback').getByRole('button', { name: 'Feedback' });
  await expect(settingsFeedback).toBeVisible();
  await settingsFeedback.scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('iphone')) {
    const buttonBox = await settingsFeedback.boundingBox();
    const fabBox = await page.getByTestId('app-feedback-button').boundingBox();
    const navBox = await page.locator('.bottom-nav').boundingBox();
    expect(buttonBox).toBeTruthy();
    expect(fabBox).toBeTruthy();
    expect(navBox).toBeTruthy();
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(navBox!.y - 4);
    const overlap = !(
      buttonBox!.x + buttonBox!.width <= fabBox!.x + 1 ||
      fabBox!.x + fabBox!.width <= buttonBox!.x + 1 ||
      buttonBox!.y + buttonBox!.height <= fabBox!.y + 1 ||
      fabBox!.y + fabBox!.height <= buttonBox!.y + 1
    );
    expect(overlap).toBe(false);
  }
  if (testInfo.project.name.includes('iphone')) {
    const settingsLines = await settingsFeedback.evaluate((button) => {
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
  await expect(page.getByRole('dialog', { name: 'Feedback for the app' })).toBeVisible();
  await saveShot(page, testInfo, 'settings-composer');
});

test('feedback composer submits through the review queue', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.getByTestId('app-feedback-button').click();
  const composer = page.getByRole('dialog', { name: 'Feedback for the app' });
  await expect(composer).toBeVisible();
  await composer.getByPlaceholder('Remembered on this device').fill('Restore check');
  await composer.getByPlaceholder('A bug, a rough step, an idea…').fill('Feedback button restore check from Playwright.');
  await composer.getByRole('button', { name: 'Send feedback' }).click();
  await expect(composer.getByRole('status')).toContainText(/Sent to the review queue|Queued, will send/);
  await saveShot(page, testInfo, 'submitted');
});
