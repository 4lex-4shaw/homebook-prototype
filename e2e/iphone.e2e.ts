import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const shot = 'docs/screens/public-launch';

test('a new iPhone visitor gets an empty home, then keeps it on another phone', async ({ page, browser }) => {
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('button', { name: 'Start my home' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try the demo' })).toBeVisible();
  await expect(page.getByText('Sign in to keep a home on your account.')).toBeVisible();
  await page.screenshot({ path: `${shot}/onboarding.png` });

  const manifestResponse = await page.request.get('/homebook-prototype/manifest.webmanifest');
  expect(manifestResponse.ok()).toBeTruthy();
  const manifest = await manifestResponse.json();
  expect(manifest.name).toBe('Homebook');
  expect(manifest.display).toBe('standalone');
  expect(manifest.theme_color).toBe('#0f3d4c');
  expect(manifest.start_url).toBe('/homebook-prototype/');
  expect(manifest.scope).toBe('/homebook-prototype/');
  expect(manifest.icons.length).toBeGreaterThan(0);
  expect((await page.request.get(String(manifest.icons[0].src))).ok()).toBeTruthy();
  expect((await page.request.get('/homebook-prototype/apple-touch-icon.png')).ok()).toBeTruthy();
  const worker = await page.request.get('/homebook-prototype/sw.js');
  expect(worker.ok()).toBeTruthy();
  expect(await worker.text()).toContain('homebook-shell');
  expect(await worker.text()).toContain("cache: 'reload'");

  await page.getByLabel('Home name').fill('PW Riverside');
  await page.getByLabel('Address Line 1').fill('Playwright 100 Test Street');
  await page.getByLabel('City').fill('New York');
  await page.getByLabel('State').selectOption('New York');
  await page.getByLabel('Zip').fill('10011');
  await page.getByRole('button', { name: 'Start my home' }).click();
  await expect(page.getByTestId('empty-home')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'PW Riverside' })).toBeVisible();
  await expect(page.getByText('Switch persona')).toHaveCount(0);
  await expect(page.getByText('Maria Alvarez')).toHaveCount(0);
  await expect(page.getByText('412 West 22nd')).toHaveCount(0);
  await expect(page.getByTestId('sync-status')).toHaveText('Backed up', { timeout: 20_000 });
  await page.screenshot({ path: `${shot}/empty-home.png` });

  await page.goto('/homebook-prototype/#/providers/new');
  const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
  await notes.scrollIntoViewIfNeeded();
  await notes.focus();
  const field = await notes.boundingBox();
  const nav = await page.locator('.bottom-nav').boundingBox();
  expect(field && nav).toBeTruthy();
  expect(field!.y).toBeGreaterThanOrEqual(0);
  expect(field!.y + field!.height).toBeLessThanOrEqual((nav?.y ?? 844) + 1);

  await page.getByLabel('Name').fill('Rin Cleaner');
  await page.getByRole('combobox', { name: 'Service', exact: true }).selectOption({ label: 'Cleaner' });
  await page.getByRole('button', { name: 'Add provider' }).click();
  await expect(page.getByRole('heading', { name: 'Rin Cleaner' })).toBeVisible();

  await page.goto('/homebook-prototype/#/knowledge/new');
  const noteForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save note' }) });
  await noteForm.getByLabel('Title').fill('Boiler closet');
  await noteForm.getByLabel('Note').fill('The shutoff is on the left.');
  await noteForm.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByRole('heading', { name: 'Boiler closet' })).toBeVisible();

  await page.goto('/homebook-prototype/#/calendar');
  await page.getByRole('button', { name: 'New event' }).click();
  const eventForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Add event' }) });
  await eventForm.getByLabel('Title').fill('Filter change');
  await eventForm.getByRole('button', { name: 'Add event' }).click();
  await expect(page.locator('article').getByText('Filter change', { exact: true })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Add to my calendar' }).first().click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.ics$/);
  const icsPath = await download.path();
  expect(icsPath).toBeTruthy();
  const ics = readFileSync(icsPath!, 'utf8');
  expect(ics).toContain('BEGIN:VCALENDAR');
  expect(ics).toContain('Filter change');

  await page.goto('/homebook-prototype/#/');
  await expect(page.getByText('Rin Cleaner')).toBeVisible();
  await expect(page.getByRole('link', { name: /Filter change/ })).toBeVisible();
  await expect(page.getByText('Provider added')).toHaveCount(0);
  await expect(page.getByText('Note saved')).toHaveCount(0);
  await expect(page.getByText('Event added')).toHaveCount(0);
  await page.screenshot({ path: `${shot}/populated-home.png` });

  await page.reload();
  await expect(page.getByText('Rin Cleaner')).toBeVisible();
  await page.goto('/homebook-prototype/#/knowledge');
  await expect(page.getByText('Boiler closet')).toBeVisible();

  await page.goto('/homebook-prototype/#/backup');
  await expect(page.getByTestId('sync-status')).toHaveText('Backed up', { timeout: 25_000 });
  const code = (await page.getByTestId('recovery-code').innerText()).replace(/\s+/g, '');
  expect(code.length).toBeGreaterThanOrEqual(22);

  const second = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const other = await second.newPage();
  try {
    await other.goto(`/homebook-prototype/#/recover/${code}`);
    await expect(other.getByRole('heading', { name: 'PW Riverside' })).toBeVisible({ timeout: 20_000 });
    await expect(other.getByText('Rin Cleaner')).toBeVisible();
    await other.goto('/homebook-prototype/#/knowledge');
    await expect(other.getByText('Boiler closet')).toBeVisible();
    await other.goto('/homebook-prototype/#/calendar');
    await expect(other.locator('article').getByText('Filter change', { exact: true })).toBeVisible();
  } finally {
    await second.close();
  }

  await page.goto('/homebook-prototype/#/backup');
  await page.getByRole('button', { name: 'Delete my home' }).click();
  await page.getByRole('button', { name: 'Delete the server copy' }).click();
  await expect(page.getByRole('button', { name: 'Start my home' })).toBeVisible({ timeout: 20_000 });
});

test('a visitor’s feedback is posted to the review queue', async ({ page }) => {
  let posted = '';
  let prefer = '';
  await page.addInitScript(() => {
    if (!navigator.serviceWorker) return;
    navigator.serviceWorker.register = () => Promise.reject(new Error('blocked in test'));
  });
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (!url.includes('/rest/v1/feedback_tickets') || route.request().method() === 'OPTIONS') {
      await route.continue();
      return;
    }
    prefer = route.request().headers().prefer ?? '';
    posted = route.request().postData() ?? '';
    await route.fulfill({
      status: 201,
      body: '',
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
    });
  });
  await page.addInitScript(() => {
    let vibes = 0;
    let nudges = 0;
    const vibrate = () => {
      vibes += 1;
      return true;
    };
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoViewPatched(this: Element, arg?: boolean | ScrollIntoViewOptions) {
      nudges += 1;
      return original.call(this, arg);
    };
    Object.assign(window, {
      __homebookVibes: () => vibes,
      __homebookNudges: () => nudges,
    });
  });
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('link', { name: /open ticket/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Feedback' }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback for the app' });
  const note = dialog.getByLabel('What should change?');
  await note.click();
  const before = await page.evaluate(() => ({
    vibes: (window as unknown as { __homebookVibes: () => number }).__homebookVibes(),
    nudges: (window as unknown as { __homebookNudges: () => number }).__homebookNudges(),
  }));
  await note.pressSequentially('The start screen should keep this note.');
  await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    for (let step = 0; step < 8; step += 1) viewport.dispatchEvent(new Event('scroll'));
  });
  const after = await page.evaluate(() => ({
    vibes: (window as unknown as { __homebookVibes: () => number }).__homebookVibes(),
    nudges: (window as unknown as { __homebookNudges: () => number }).__homebookNudges(),
  }));
  expect(after.vibes).toBe(before.vibes);
  expect(after.nudges).toBe(before.nudges);
  await dialog.getByRole('button', { name: 'Send feedback' }).click();
  await expect(dialog.getByText('Sent to the review queue.')).toBeVisible();
  expect(posted).toContain('The start screen should keep this note.');
  expect(posted).toContain('"flow":"account"');
  expect(prefer).not.toContain('return=representation');
  await expect(dialog.getByRole('link', { name: /open ticket/i })).toHaveCount(0);
  await page.goto('/homebook-prototype/#/review');
  await expect(page.getByRole('heading', { name: 'Feedback tickets' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in to see tickets' })).toBeVisible();
});

test('iPhone install steps point at Safari’s own menu', async ({ page }) => {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Get the app' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add Homebook to your home screen' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Safari's menu");
  await expect(dialog).toContainText('three-dot button');
  await expect(dialog).toContainText('Add to Home Screen');
  await expect(dialog).toContainText('Edit Actions');
  await expect(dialog).toContainText('Open as Web App');
  await expect(dialog.getByRole('link')).toHaveCount(0);
  const box = await dialog.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});
