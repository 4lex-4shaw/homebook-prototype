import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

function envValue(name: string): string {
  const raw = readFileSync(new URL('../.env', import.meta.url), 'utf8');
  const line = raw.split('\n').find((row) => row.startsWith(`${name}=`));
  return line?.slice(name.length + 1).trim() ?? '';
}

const supabaseUrl = envValue('VITE_SUPABASE_URL');
const supabaseKey = envValue('VITE_SUPABASE_PUBLISHABLE_KEY');

async function cameraJpeg(page: import('@playwright/test').Page, width: number, height: number) {
  const bytes = await page.evaluate(async ({ width: w, height: h }) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.fillStyle = '#c0392b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f1c40f';
    ctx.fillRect(40, 40, Math.max(20, w / 4), Math.max(20, h / 4));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) throw new Error('jpeg');
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, { width, height });
  return Buffer.from(bytes);
}

async function mockHomeMedia(page: import('@playwright/test').Page) {
  const files = new Map<string, Buffer>();
  await page.route((url) => url.href.includes('/storage/v1/object/'), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = decodeURIComponent(url.pathname);
    if (path.includes('/object/sign/')) {
      const objectPath = path.split('/object/sign/')[1] ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedURL: `/object/sign/${objectPath}?token=e2e` }),
      });
      return;
    }
    if (path.includes('/object/sign/homebook-media/') || url.searchParams.get('token') === 'e2e') {
      const objectPath = path.split('/homebook-media/')[1] ?? '';
      const body = files.get(objectPath) ?? Buffer.from([]);
      await route.fulfill({ status: 200, contentType: 'image/jpeg', body });
      return;
    }
    if (request.method() === 'POST' || request.method() === 'PUT') {
      const objectPath = path.split('/homebook-media/')[1] ?? path;
      files.set(objectPath, request.postDataBuffer() ?? Buffer.from([]));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ Key: objectPath }),
      });
      return;
    }
    await route.continue();
  });
  await page.route((url) => url.href.includes('/storage/v1/object/sign/'), async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET') {
      const objectPath = decodeURIComponent(url.pathname).split('/homebook-media/')[1] ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: files.get(objectPath) ?? Buffer.from([]),
      });
      return;
    }
    await route.fallback();
  });
}

async function openEmptyHome(page: import('@playwright/test').Page) {
  await mockHomeMedia(page);
  await page.goto('/homebook-prototype/');
  const key = await page.evaluate(() => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const recovery = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    localStorage.clear();
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: recovery,
      homeId: null,
      name: 'Photo test home',
      address: '1 Photo Test St',
      phone: '',
      profileUpdatedAt: new Date().toISOString(),
      tombstones: [],
    }));
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1,
      persona: 'customer',
      activeSpId: '',
      items: [],
      threads: [],
      messages: [],
      visits: [],
      notifications: [],
      sentPackets: [],
      dismissedOffers: [],
      voiceNotes: [],
      kbProposals: [],
      providers: [],
      appointments: [],
      rooms: [],
      emergency: [],
      issues: [],
      reimbursements: [],
      payRecords: [],
    }));
    return recovery;
  });
  await page.goto('/homebook-prototype/#/house');
  await page.reload();
  await expect(page.getByTestId('house-home')).toBeVisible();
  await expect(page.getByTestId('home-photos')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('homebook.home.meta.v1') ?? '{}').homeId ?? '';
    } catch {
      return '';
    }
  })).not.toBe('');
  return key;
}

async function deleteHome(key: string) {
  if (!supabaseUrl || !supabaseKey || !key) return;
  await fetch(`${supabaseUrl}/rest/v1/rpc/home_delete`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_key: key }),
  }).catch(() => undefined);
}

async function assertRenderedPhotos(page: import('@playwright/test').Page) {
  await expect(page.getByText('Photo unavailable')).toHaveCount(0);
  const images = page.locator('img');
  const count = await images.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const photo = images.nth(index);
    if (!(await photo.isVisible())) continue;
    await expect.poll(async () => photo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  }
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

test.use({ serviceWorkers: 'block' });

test('empty real home saves a My home photo and keeps it after three reloads', async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  let homeKey = '';
  try {
    homeKey = await openEmptyHome(page);
    await expect(page.getByText('No rooms yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add room' })).toBeVisible();
    if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);

    const jpeg = await cameraJpeg(page, 1200, 900);
    await page.getByTestId('home-add-photo').setInputFiles({
      name: 'IMG_2201.jpg',
      mimeType: 'image/jpeg',
      buffer: jpeg,
    });

    await expect(page.getByTestId('photo-confirm')).toBeVisible();
    await expect(page.getByTestId('save-photo')).toBeVisible();
    await expect(page.getByTestId('save-photo')).toHaveText('Save photo');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(page.getByTestId('house-home')).toHaveAttribute('data-photo-count', '0');
    if (testInfo.project.name.includes('iphone')) {
      await assertOneLineButtons(page);
      const saveBox = await page.getByTestId('save-photo').boundingBox();
      const navLocator = page.locator('.bottom-nav');
      const navBox = (await navLocator.count()) ? await navLocator.boundingBox() : null;
      expect(saveBox).toBeTruthy();
      expect((saveBox?.y ?? 0) + (saveBox?.height ?? 0)).toBeLessThanOrEqual((navBox?.y ?? 844) + 1);
    }

    const photoPush = page.waitForResponse((response) => response.url().includes('home_push') && response.ok(), { timeout: 20_000 });
    const toastSeen = page.locator('.toast').filter({ hasText: /Photo saved|Could not save|only on this phone/ }).waitFor({ timeout: 12_000 }).then(() => true).catch(() => false);
    await page.getByTestId('save-photo').click();

    await expect(page.getByTestId('home-photo-grid').locator('img').first()).toBeVisible();
    await expect.poll(async () => page.getByTestId('house-home').getAttribute('data-photo-count')).not.toBe('0');
    expect(await toastSeen).toBeTruthy();
    const stored = await page.evaluate(() => localStorage.getItem('homebook.home.v1') ?? '');
    expect(stored).toContain('storage:');
    expect(stored).toContain('/rooms/');
    expect(stored).not.toMatch(/"photo":"media:/);
    await photoPush;

    for (let reload = 0; reload < 3; reload += 1) {
      await page.reload();
      await expect(page.getByTestId('house-home')).toBeVisible();
      await expect(page.getByTestId('home-photo-grid').locator('img').first()).toBeVisible();
      await assertRenderedPhotos(page);
    }

    expect(consoleErrors.filter((line) => line.includes('ERR_FILE_NOT_FOUND'))).toEqual([]);
    if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);
    await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-empty-home-photo.png` });
  } finally {
    await deleteHome(homeKey);
  }
});

test('canceling a selected My home photo does not save it', async ({ page }) => {
  let homeKey = '';
  try {
    homeKey = await openEmptyHome(page);
    const jpeg = await cameraJpeg(page, 800, 600);
    await page.getByTestId('home-add-photo').setInputFiles({
      name: 'IMG_2202.jpg',
      mimeType: 'image/jpeg',
      buffer: jpeg,
    });
    await expect(page.getByTestId('photo-confirm')).toBeVisible();
    await page.getByTestId('cancel-photo').click();
    await expect(page.getByTestId('photo-confirm')).toHaveCount(0);
    await expect(page.getByTestId('house-home')).toHaveAttribute('data-photo-count', '0');
    const stored = await page.evaluate(() => localStorage.getItem('homebook.home.v1') ?? '');
    expect(stored).not.toContain('/rooms/');
  } finally {
    await deleteHome(homeKey);
  }
});
