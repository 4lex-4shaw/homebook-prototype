import { expect, test } from '@playwright/test';

async function openOwners(page: import('@playwright/test').Page, testInfo: import('@playwright/test').TestInfo) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('link', { name: 'People' }).first()).toBeVisible();
  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: /Owners/ }).click();
  await expect(page.getByTestId('co-owner-panel')).toBeVisible();
}

test('co-owner QR and share link open the join page', async ({ page }, testInfo) => {
  await openOwners(page, testInfo);
  const panel = page.getByTestId('co-owner-panel');
  await panel.getByTestId('invite-channel-qr').click();
  await panel.getByRole('button', { name: 'Invite Co-Owner' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  await expect(page.getByTestId('invite-qr-ready')).toContainText('QR invite ready');
  await expect(page.getByTestId('share-copy')).toBeVisible();
  await expect(page.getByTestId('share-link')).toBeVisible();
  const qrUrl = await page.getByTestId('invite-url-text').innerText();
  expect(qrUrl).toContain('#/invite/');
  expect(qrUrl).not.toContain('capacitor://');

  await page.goto(qrUrl);
  await expect(page.getByTestId('helper-invite')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join as Owner' })).toBeVisible();

  await openOwners(page, testInfo);
  await page.getByTestId('co-owner-panel').getByTestId('invite-channel-link').click();
  await page.getByTestId('co-owner-panel').getByRole('button', { name: 'Invite Co-Owner' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toContainText('Link invite ready');
  const linkUrl = await page.getByTestId('invite-url-text').innerText();
  expect(linkUrl).toContain('#/invite/');
  await page.goto(linkUrl);
  await expect(page.getByRole('button', { name: 'Join as Owner' })).toBeVisible();

  await page.goto('/homebook-prototype/?demo=1#/invite-person');
  await page.getByTestId('invite-kind-co-owner').click();
  await expect(page.getByTestId('invite-channel-qr')).toBeVisible();
  await expect(page.getByTestId('invite-channel-link')).toBeVisible();
  await page.getByTestId('invite-channel-link').click();
  await page.getByRole('button', { name: 'Invite Co-Owner' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  const personUrl = await page.getByTestId('invite-url-text').innerText();
  expect(personUrl).toContain('#/invite/');
});
