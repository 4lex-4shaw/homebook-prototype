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

async function openEmptyHome(page: import('@playwright/test').Page) {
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

test('empty real home saves a My home photo and keeps it after three reloads', async ({ page }, testInfo) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  let homeKey = '';
  const pushes: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('home_push')) pushes.push(request.postData() ?? '');
  });

  try {
    homeKey = await openEmptyHome(page);
    await expect(page.getByText('No rooms yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add room' })).toBeVisible();
    if (testInfo.project.name.includes('iphone')) await assertOneLineButtons(page);

    const jpeg = await cameraJpeg(page, 1200, 900);
    await page.getByTestId('home-photos').locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'IMG_2201.jpg',
      mimeType: 'image/jpeg',
      buffer: jpeg,
    });

    await expect(page.getByText('Photo saved')).toBeVisible();
    await expect(page.getByTestId('home-photo-grid').locator('img').first()).toBeVisible();
    await expect.poll(async () => page.getByTestId('house-home').getAttribute('data-photo-count')).not.toBe('0');
    await expect.poll(() => pushes.some((body) => body.includes('storage:') && body.includes('/rooms/'))).toBeTruthy();

    const stored = await page.evaluate(() => localStorage.getItem('homebook.home.v1') ?? '');
    expect(stored).toContain('storage:');
    expect(stored).toContain('/rooms/');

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
