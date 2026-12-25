import { expect, test } from '@playwright/test';

const shot = 'docs/screens/phase-4';
const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function saveShot(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
  const file = `${testInfo.project.name}-${name}.png`;
  await page.screenshot({ path: `${shot}/${file}` });
  await page.screenshot({ path: `${artifacts}/phase4-${file}` });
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

test('phase 4 rich inbox, live visit, fix queue, pay, and dark inbox', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/messages/thread-maria');
  await expect(page.getByTestId('rich-thread')).toBeVisible();
  await expect(page.getByTestId('voice-waveform').first()).toBeVisible();
  await expect(page.getByTestId('markup-photo')).toBeVisible();
  await expect(page.getByRole('switch', { name: /Also add to Homebook/ })).toBeVisible();
  await expect(page.getByTestId('save-house-rule').first()).toBeHidden();
  await expect(page.getByText('Seen').first()).toBeVisible();
  await page.getByTestId('markup-photo').scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'inbox-rich');

  const homebookSwitch = page.getByRole('switch', { name: /Also add to Homebook/ });
  if ((await homebookSwitch.getAttribute('aria-checked')) !== 'true') await homebookSwitch.click();
  await page.getByLabel('Message Maria').fill('Please wipe the espresso wand.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Also saved to Homebook').first()).toBeVisible();

  await page.evaluate(() => localStorage.clear());
  await openDemo(page);
  await switchHelper(page, /Maria Alvarez/);
  await page.goto('/homebook-prototype/#/visits/visit-maria-alex-today');
  await expect(page.getByTestId('live-visit')).toBeVisible();
  await expect(page.getByTestId('check-in')).toBeVisible();
  await expect(page.getByTestId('visit-checklist')).toBeVisible();
  await expect(page.getByTestId('before-you-leave')).toBeVisible();
  await page.getByTestId('live-visit').scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'live-visit');
  await page.getByTestId('check-in').click();
  await expect(page.getByTestId('live-visit-status')).toHaveText('Here now');
  await page.getByTestId('visit-checklist').getByRole('button', { name: /Kitchen/ }).click();

  await page.goto('/homebook-prototype/#/sp');
  await expect(page.getByTestId('helper-flags')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Running low' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Report issue' }).click();
  await expect(page.getByTestId('issue-sheet')).toBeVisible();
  await page.getByRole('button', { name: 'Send' }).click();
  await switchHelper(page, /Alex Chen/);
  await expect(page.getByTestId('fix-queue')).toBeVisible();
  await expect(page.getByTestId('restock-queue')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Restock & Fix Queue' })).toHaveCount(0);
  await page.getByTestId('fix-queue').scrollIntoViewIfNeeded();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'fix-queue');

  await switchHelper(page, /Maria Alvarez/);
  await page.goto('/homebook-prototype/#/sp/payments');
  await expect(page.getByTestId('reimburse-panel')).toBeVisible();
  await expect(page.getByTestId('pay-handoff')).toBeVisible();
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await expect(page.getByTestId('pay-handoff').getByRole('link', { name: 'Venmo' })).toBeVisible();
  await expect(page.getByTestId('pay-handoff').getByRole('link', { name: 'Zelle' })).toBeVisible();
  await expect(page.getByTestId('pay-handoff').getByRole('link', { name: 'Apple Cash' })).toBeVisible();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await saveShot(page, testInfo, 'pay-reimburse');

  await page.evaluate(() => localStorage.clear());
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDemo(page);
  await page.goto('/homebook-prototype/#/messages/thread-maria');
  await expect(page.getByTestId('voice-bubble')).toBeVisible();
  await page.getByTestId('markup-photo').scrollIntoViewIfNeeded();
  await saveShot(page, testInfo, 'inbox-dark');
});
