import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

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

test('note photos from a camera-sized JPEG render instead of a blank card', async ({ page }, testInfo) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/knowledge/kb-lockbox');
  await expect(page.getByRole('heading', { name: 'Photos of the home' })).toBeVisible();

  const jpeg = await cameraJpeg(page, 1600, 1200);
  const before = await page.locator('.photo-grid figure.photo').count();
  await page.getByTestId('note-add-photo').setInputFiles({
    name: 'IMG_4088.jpg',
    mimeType: 'image/jpeg',
    buffer: jpeg,
  });

  await expect(page.getByTestId('photo-confirm')).toBeVisible();
  await expect(page.getByTestId('save-photo')).toBeVisible();
  await expect(page.getByTestId('save-photo')).toHaveText('Save photo');
  await expect(page.locator('.photo-grid figure.photo')).toHaveCount(before);
  if (testInfo.project.name.includes('iphone')) {
    const saveBox = await page.getByTestId('save-photo').boundingBox();
    const navLocator = page.locator('.bottom-nav');
    const navBox = (await navLocator.count()) ? await navLocator.boundingBox() : null;
    expect(saveBox).toBeTruthy();
    expect((saveBox?.y ?? 0) + (saveBox?.height ?? 0)).toBeLessThanOrEqual((navBox?.y ?? 844) + 1);
    const lines = await page.getByTestId('save-photo').evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return new Set([...range.getClientRects()].filter((rect) => rect.width > 0 && rect.height > 0).map((rect) => Math.round(rect.top))).size;
    });
    expect(lines).toBe(1);
  }
  await page.getByTestId('save-photo').click();

  await expect(page.locator('.photo-grid figure.photo')).toHaveCount(before + 1);
  const photo = page.locator('.photo-grid figure.photo').last().locator('img');
  await expect(photo).toBeVisible();
  await expect.poll(async () => photo.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  const src = await photo.getAttribute('src');
  expect(src ?? '').toMatch(/^(blob:|data:|https?:)/);
  expect(src ?? '').not.toMatch(/^media:/);
  expect(src ?? '').not.toMatch(/^storage:/);

  const color = await photo.evaluate((node: HTMLImageElement) => {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(node, 0, 0, 8, 8);
    const pixel = ctx.getImageData(1, 1, 1, 1).data;
    return `${pixel[0]},${pixel[1]},${pixel[2]}`;
  });
  expect(color).not.toBe('231,220,200');

  await photo.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-note-photo.png` });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Photos of the home' })).toBeVisible();
  await expect(page.locator('.photo-grid figure.photo')).toHaveCount(before + 1);
  const restored = page.locator('.photo-grid figure.photo').last().locator('img');
  await expect(restored).toBeVisible();
  await expect.poll(async () => restored.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  const restoredSrc = await restored.getAttribute('src');
  expect(restoredSrc ?? '').toMatch(/^(blob:|data:|https?:)/);
});
