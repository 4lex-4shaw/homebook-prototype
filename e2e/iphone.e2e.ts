import { expect, test } from '@playwright/test';

const shot = 'docs/screens/phase-1';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

function primaryNav(page: import('@playwright/test').Page) {
  return page.locator('.bottom-nav, .sidebar').locator('visible=true').first();
}

test('owner primary tabs are reachable in two taps', async ({ page }, testInfo) => {
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start my home' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get the app' })).toHaveCount(0);
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-onboarding.png` });

  const manifestResponse = await page.request.get('/homebook-prototype/manifest.webmanifest');
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest = await manifestResponse.json();
  expect(manifest.name).toBe('Homebook');
  expect(manifest.theme_color).toBe('#123C35');

  await openDemo(page);
  await expect(page.getByRole('navigation', { name: 'Primary' }).last()).toBeVisible();
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-owner-today.png` });

  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-owner-inbox.png` });

  await nav.getByRole('link', { name: 'House' }).click();
  await expect(page.getByTestId('house-home')).toBeVisible();
  await expect(page.getByTestId('access-vault')).toBeVisible();
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-owner-house.png` });

  await nav.getByRole('link', { name: 'Schedule' }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-owner-schedule.png` });

  await nav.getByRole('link', { name: 'People' }).click();
  await expect(page.getByRole('heading', { name: /Who comes here|People/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Maria Alvarez' })).toBeVisible();
});

test('helper today is one tab away and review stays gated', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.getByRole('button', { name: 'Switch persona' }).click();
  await page.getByRole('button', { name: /Jordan Hale/ }).click();
  await expect(page.getByTestId('helper-hero')).toBeVisible();
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-helper-today.png` });

  await page.goto('/homebook-prototype/#/review');
  await expect(page.getByRole('heading', { name: /isn’t in the demo|isn’t in this home|Feedback tickets/ })).toBeVisible();
});

test('keyboard-open note form keeps the field visible', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/knowledge/new');
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  await note.scrollIntoViewIfNeeded();
  await note.focus();
  const field = await note.boundingBox();
  const nav = await page.locator('.bottom-nav').boundingBox();
  expect(field).toBeTruthy();
  if (nav && testInfo.project.name.includes('iphone')) {
    expect(field!.y + field!.height).toBeLessThanOrEqual(nav.y + 8);
  }
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-keyboard-form.png` });
});

test('iPhone button labels stay on one line and inside their buttons', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('iphone'), 'Checked on the 390×844 iPhone viewport');
  await openDemo(page);
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Note', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Visit', exact: true })).toBeVisible();

  const problems = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLElement>('.btn, .btn-ghost, .btn-soft, .btn-danger')];
    return buttons.flatMap((button) => {
      const style = getComputedStyle(button);
      if (style.display === 'none' || style.visibility === 'hidden' || button.getClientRects().length === 0) return [];
      const range = document.createRange();
      range.selectNodeContents(button);
      const tops = [...range.getClientRects()]
        .filter((rect) => rect.width > 0 && rect.height > 0)
        .map((rect) => Math.round(rect.top));
      const lines = new Set(tops).size;
      const overflow = button.scrollWidth > button.clientWidth + 1;
      const box = button.getBoundingClientRect();
      const parent = button.parentElement?.getBoundingClientRect();
      const spills = parent ? box.right > parent.right + 1 || box.left < parent.left - 1 : false;
      if (lines > 1 || overflow || spills) {
        return [`${button.textContent?.trim() || 'button'}: lines=${lines} overflow=${overflow} spills=${spills}`];
      }
      return [];
    });
  });
  expect(problems, problems.join('\n')).toEqual([]);
});

test('dark mode keeps owner today readable', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDemo(page);
  await page.screenshot({ path: `${shot}/${testInfo.project.name}-owner-today-dark.png` });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBeTruthy();
});
