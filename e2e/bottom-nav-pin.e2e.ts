import { expect, test } from '@playwright/test';

async function navGap(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const nav = document.querySelector('.bottom-nav');
    if (!(nav instanceof HTMLElement)) return null;
    const rect = nav.getBoundingClientRect();
    return {
      gap: window.innerHeight - rect.bottom,
      scrollY: window.scrollY,
      position: getComputedStyle(nav).position,
    };
  });
}

async function scrollContentToEnd(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const selector of ['.main', '.signed-out-main']) {
      const pane = document.querySelector(selector);
      if (pane) pane.scrollTop = pane.scrollHeight;
    }
  });
}

test('phone bottom navbar stays on the screen bottom after scrolling', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('iphone'), 'Checked on the iPhone viewport');

  await page.goto('/homebook-prototype/');
  await expect(page.locator('.bottom-nav')).toBeVisible();
  const welcomeBefore = await navGap(page);
  expect(welcomeBefore?.position).toBe('fixed');
  expect(Math.abs(welcomeBefore?.gap ?? 99)).toBeLessThanOrEqual(1);

  await scrollContentToEnd(page);
  const welcomeAfter = await navGap(page);
  expect(welcomeAfter?.scrollY).toBe(0);
  expect(Math.abs(welcomeAfter?.gap ?? 99)).toBeLessThanOrEqual(1);

  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.locator('.main')).toBeVisible();
  await page.goto('/homebook-prototype/#/settings');
  await expect(page.locator('.bottom-nav')).toBeVisible();
  const settingsBefore = await navGap(page);
  expect(Math.abs(settingsBefore?.gap ?? 99)).toBeLessThanOrEqual(1);
  await scrollContentToEnd(page);
  const settingsAfter = await navGap(page);
  expect(settingsAfter?.scrollY).toBe(0);
  expect(Math.abs(settingsAfter?.gap ?? 99)).toBeLessThanOrEqual(1);
});
