import { expect, test } from '@playwright/test';

const shot = 'docs/screens/phase-3';
const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function saveShot(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
  const file = `${testInfo.project.name}-${name}.png`;
  await page.screenshot({ path: `${shot}/${file}` });
  await page.screenshot({ path: `${artifacts}/phase3-${file}` });
}

async function assertOneLineButtons(page: import('@playwright/test').Page) {
  const problems = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLElement>('.btn, .btn-ghost, .btn-soft, .btn-danger')];
    return buttons.flatMap((button) => {
      const style = getComputedStyle(button);
      if (style.display === 'none' || style.visibility === 'hidden' || button.getClientRects().length === 0) return [];
      const range = document.createRange();
      range.selectNodeContents(button);
      const tops = [...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => Math.round(rect.top));
      const lines = new Set(tops).size;
      const overflow = button.scrollWidth > button.clientWidth + 1;
      if (lines > 1 || overflow) return [`${button.textContent?.trim() || 'button'}: lines=${lines} overflow=${overflow}`];
      return [];
    });
  });
  expect(problems, problems.join('\n')).toEqual([]);
}

async function switchHelper(page: import('@playwright/test').Page, name: RegExp) {
  const switchPersona = page.getByRole('button', { name: 'Switch persona' });
  if (!(await switchPersona.isVisible())) await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await switchPersona.click();
  await page.getByRole('button', { name }).click();
}

test('phase 3 vault, rooms, emergency, translation, and dark house', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/house?tab=access');
  await expect(page.getByTestId('access-vault')).toBeVisible();
  await page.getByRole('button', { name: 'Unlock with Face ID' }).click();
  await expect(page.getByTestId('vault-unlocked')).toBeVisible();
  await expect(page.getByTestId('wifi-qr')).toBeVisible();
  await expect(page.locator('div').filter({ hasText: /^ChenNest · marigold-22$/ })).toBeVisible();
  await page.getByTestId('wifi-qr').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('wifi-qr').locator('img')).toBeVisible();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'vault');

  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByTestId('hotspot-viewer')).toBeVisible();
  await expect(page.getByTestId('hotspot-callout')).toBeVisible();
  await page.getByRole('button', { name: 'Espresso' }).click({ force: true });
  await expect(page.getByTestId('hotspot-callout')).toContainText('dry cloth');
  await page.getByTestId('room-card').scrollIntoViewIfNeeded();
  await saveShot(page, testInfo, 'room-hotspots');

  await page.goto('/homebook-prototype/#/house?tab=access');
  await page.getByTestId('emergency-open').click();
  await expect(page.getByTestId('emergency-sheet')).toBeVisible();
  await expect(page.getByTestId('shutoff-water')).toBeVisible();
  await expect(page.getByTestId('shutoff-gas')).toBeVisible();
  await page.getByRole('heading', { name: 'Emergency & shutoffs' }).scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'emergency-sheet');
  await page.getByRole('button', { name: 'Close' }).click({ force: true });

  await page.evaluate(() => localStorage.clear());
  await openDemo(page);
  await switchHelper(page, /Maria Alvarez/);
  await page.goto('/homebook-prototype/#/house?tab=access');
  await expect(page.getByTestId('access-vault')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Visit-Window Auto-Lock' })).toHaveCount(0);
  await expect(page.getByTestId('vault-helper-locked')).toHaveCount(0);
  await page.getByRole('button', { name: 'Unlock with Face ID' }).click();
  await expect(page.getByTestId('vault-unlocked')).toBeVisible();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'vault-helper-unlocked');

  await page.goto('/homebook-prototype/#/house?room=entry');
  await page.getByTestId('room-card').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('translate-toggle').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show original' }).first()).toBeVisible();
  await expect(page.getByText('Entrada')).toBeVisible();
  await saveShot(page, testInfo, 'translated');

  await page.evaluate(() => localStorage.clear());
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDemo(page);
  await page.goto('/homebook-prototype/#/house?room=kitchen');
  await expect(page.getByTestId('room-guide')).toHaveCount(0);
  await page.getByTestId('room-card').scrollIntoViewIfNeeded();
  await saveShot(page, testInfo, 'house-dark');
});
