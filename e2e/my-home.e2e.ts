import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function repoSnapshot(page: import('@playwright/test').Page) {
  const home = page.getByTestId('house-home');
  await expect(home).toBeVisible();
  await expect(page.getByTestId('my-home')).toHaveText('My home');
  await expect(page.getByTestId('home-photos')).toBeVisible();
  await page.getByTestId('homebook-tabs').getByRole('button', { name: 'Access' }).click();
  await expect(page.getByTestId('access-vault')).toBeVisible();
  await page.getByTestId('homebook-tabs').getByRole('button', { name: 'Book' }).click();
  await expect(page.getByTestId('my-home-notes')).toBeVisible();
  return {
    hash: new URL(page.url()).hash.split('?')[0],
    repo: await home.getAttribute('data-home-repo'),
    photos: await home.getAttribute('data-photo-count'),
    notes: await home.getAttribute('data-note-count'),
  };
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

test('every My home entry point opens the same photos and home details', async ({ page }, testInfo) => {
  await openDemo(page);
  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');

  await page.getByTestId('open-my-home').click();
  const fromToday = await repoSnapshot(page);
  expect(fromToday.hash).toBe('#/house');
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-my-home-today.png` });

  await page.goto('/homebook-prototype/#/');
  await nav.getByRole('link', { name: 'Homebook', exact: true }).click();
  const fromNav = await repoSnapshot(page);
  expect(fromNav).toEqual(fromToday);

  await page.goto('/homebook-prototype/#/knowledge');
  const fromKnowledge = await repoSnapshot(page);
  expect(fromKnowledge).toEqual(fromToday);

  await page.goto('/homebook-prototype/#/home');
  const fromHomeAlias = await repoSnapshot(page);
  expect(fromHomeAlias).toEqual(fromToday);

  await page.goto('/homebook-prototype/#/settings');
  await page.getByTestId('open-my-home').click();
  const fromSettings = await repoSnapshot(page);
  expect(fromSettings).toEqual(fromToday);

  await expect(page.getByTestId('home-photo-grid').locator('img').first()).toBeVisible();
  await expect(page.getByText('How to run the laundry')).toBeVisible();
  if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-my-home-canonical.png` });
});
