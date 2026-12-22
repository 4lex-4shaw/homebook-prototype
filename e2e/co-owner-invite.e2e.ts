import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/');
  await page.getByRole('button', { name: 'Explore Interactive Demo (Alex\'s Chelsea Apt)' }).click();
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

test('share the home shows accepted co-owners apart from pending invites', async ({ page }, testInfo) => {
  await openDemo(page);
  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'People' }).click();
  const panel = page.getByTestId('co-owner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('co-owner-accepted-list')).toContainText('Jamie Chen');
  await expect(page.getByTestId('co-owner-accepted-row')).toContainText('Co-owner');
  await expect(page.getByTestId('co-owner-pending-list')).toContainText('Pending invites');
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByRole('textbox', { name: 'Email' }).fill('ana@example.com');
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('co-owner-pending-row')).toContainText('Ana Forshaw');
  await expect(page.getByTestId('co-owner-pending-row')).toContainText('Invite sent');
  await expect(page.getByTestId('co-owner-accepted-row')).toContainText('Jamie Chen');
  const cancel = page.getByRole('button', { name: 'Cancel' });
  if (await cancel.count()) {
    await expect(cancel.first()).toBeVisible();
  }
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-co-owner-panel.png`, fullPage: true });
});

test('a live co-owner invite cannot be accepted before sign-in', async ({ page }) => {
  await page.goto('/homebook-prototype/');
  await page.evaluate(() => {
    localStorage.setItem('homebook.magicInvites.v1', JSON.stringify([{
      token: 'live-co-owner-token',
      homeName: 'Chelsea apartment',
      address: '412 West 22nd Street, Apt 4B',
      helperName: 'Ana Forshaw',
      role: 'co_owner',
      language: 'en',
      contact: '5083082958',
      createdAt: '2026-12-22T00:30:19.000Z',
      expiresAt: '2027-01-05T00:30:19.000Z',
    }]));
  });
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page.getByTestId('helper-invite')).toBeVisible();
  await expect(page.getByTestId('co-owner-sign-in-required')).toBeVisible();
  await expect(page.getByTestId('invite-open-packet')).toHaveCount(0);
  await expect(page.getByTestId('helper-packet')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Join as co-owner' })).toHaveCount(0);
  const pending = await page.evaluate(() => localStorage.getItem('homebook.pendingInvite.v1'));
  expect(pending).toBe('live-co-owner-token');
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${test.info().project.name}-co-owner-signin.png`, fullPage: true });
});

test('demo helper invite still opens the packet', async ({ page }) => {
  await page.goto('/homebook-prototype/#/invite/demo-helper-maria');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
});
