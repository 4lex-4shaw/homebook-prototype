import { expect, test } from '@playwright/test';

const shot = 'docs/screens/phase-2';
const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function saveShot(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo, name: string) {
  const file = `${testInfo.project.name}-${name}.png`;
  await page.screenshot({ path: `${shot}/${file}` });
  await page.screenshot({ path: `${artifacts}/phase2-${file}` });
}

function primaryNav(page: import('@playwright/test').Page) {
  return page.locator('.bottom-nav, .sidebar').locator('visible=true').first();
}

test('owner primary tabs are reachable in two taps', async ({ page }, testInfo) => {
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New to Homebook? Create an account' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start my home' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get the app' })).toHaveCount(0);
  await saveShot(page, testInfo, 'welcome');

  const manifestResponse = await page.request.get('/homebook-prototype/manifest.webmanifest');
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest = await manifestResponse.json();
  expect(manifest.name).toBe('Homebook');
  expect(manifest.theme_color).toBe('#165B33');

  await openDemo(page);
  await expect(page.getByRole('navigation', { name: 'Primary' }).last()).toBeVisible();
  await expect(page.getByTestId('quick-setup')).toBeVisible();
  await expect(page.getByText('Add Entry & Wi-Fi')).toBeVisible();
  await expect(page.getByText('Invite First Helper')).toBeVisible();
  await expect(page.getByText('Add First Room Note')).toBeVisible();
  await saveShot(page, testInfo, 'owner-today');

  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'Messages' }).click();
  await expect(page.getByPlaceholder('Search messages & voice transcripts…')).toBeVisible();
  await saveShot(page, testInfo, 'owner-inbox');

  await nav.getByRole('link', { name: 'Homebook', exact: true }).click();
  await expect(page.getByTestId('house-home')).toBeVisible();
  await page.goto('/homebook-prototype/#/house?tab=access');
  await expect(page.getByTestId('access-vault')).toBeVisible();
  await saveShot(page, testInfo, 'owner-house');

  await page.goto('/homebook-prototype/#/schedule');
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await saveShot(page, testInfo, 'owner-schedule');

  await page.goto('/homebook-prototype/#/');
  await nav.getByRole('link', { name: 'People' }).click();
  await expect(page.getByRole('button', { name: /Providers/ })).toBeVisible();
  await expect(page.getByText('Maria Alvarez')).toBeVisible();
  await page.getByRole('button', { name: /Owners/ }).click();
  await expect(page.getByTestId('co-owner-panel')).toBeVisible();
  await saveShot(page, testInfo, 'co-owner');
});

test('phase 2 invite, vendor pass, and helper today', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/people?invite=1');
  await expect(page.getByTestId('magic-invite-sheet')).toBeVisible();
  await saveShot(page, testInfo, 'magic-invite');
  if (testInfo.project.name.includes('iphone')) {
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

  await page.goto('/homebook-prototype/#/pass/demo-plumber-active');
  await expect(page.getByTestId('vendor-pass-active')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Kitchen sink' })).toBeVisible();
  await saveShot(page, testInfo, 'vendor-pass-active');

  await page.goto('/homebook-prototype/#/pass/demo-plumber-expired');
  await expect(page.getByTestId('vendor-pass-expired')).toBeVisible();
  await expect(page.getByText('This pass has ended')).toBeVisible();
  await expect(page.getByText('1948')).toHaveCount(0);
  await saveShot(page, testInfo, 'vendor-pass-expired');

  await page.goto('/homebook-prototype/#/pass/demo-plumber-revoked');
  await expect(page.getByTestId('vendor-pass-expired')).toBeVisible();
  await expect(page.getByText('marigold')).toHaveCount(0);

  await page.evaluate(() => localStorage.clear());
  await openDemo(page);
  const switchPersona = page.getByRole('button', { name: 'Switch persona' });
  if (!(await switchPersona.isVisible())) await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await switchPersona.click();
  await page.getByRole('button', { name: /Jordan Hale/ }).click();
  await expect(page.getByTestId('helper-hero')).toBeVisible();
  await saveShot(page, testInfo, 'helper-today');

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
  const navLocator = page.locator('.bottom-nav');
  const nav = (await navLocator.count()) ? await navLocator.boundingBox() : null;
  expect(field).toBeTruthy();
  if (nav && testInfo.project.name.includes('iphone')) {
    expect(field!.y + field!.height).toBeLessThanOrEqual(nav.y + 8);
  } else if (testInfo.project.name.includes('iphone')) {
    expect(field!.y + field!.height).toBeLessThanOrEqual(844);
  }
  await saveShot(page, testInfo, 'keyboard-form');
});

test('iPhone button labels stay on one line and inside their buttons', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('iphone'), 'Checked on the 390×844 iPhone viewport');
  await openDemo(page);
  await expect(page.getByRole('link', { name: 'Message', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Note', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request visit', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Demo', exact: true })).toBeVisible();
  await expect(page.getByTestId('app-feedback-button')).toBeHidden();

  const problems = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll<HTMLElement>('.btn, .btn-ghost, .btn-soft, .btn-danger, .app-feedback-tab')];
    return buttons.flatMap((button) => {
      const style = getComputedStyle(button);
      if (style.display === 'none' || style.visibility === 'hidden' || button.getClientRects().length === 0) return [];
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
  await saveShot(page, testInfo, 'owner-today-dark');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(247, 246, 241)');
});

test('welcome buttons stay on one line', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('iphone'), 'Checked on the 390×844 iPhone viewport');
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('button', { name: 'New to Homebook? Create an account' })).toBeVisible();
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
      if (lines > 1 || overflow) return [`${button.textContent?.trim() || 'button'}: lines=${lines} overflow=${overflow}`];
      return [];
    });
  });
  expect(problems, problems.join('\n')).toEqual([]);
});
