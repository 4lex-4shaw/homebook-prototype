import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const artifacts = '/opt/cursor/artifacts';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

test('share the home shows accepted co-owners apart from pending invites', async ({ page }, testInfo) => {
  await openDemo(page);
  const nav = page.locator(testInfo.project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: /Co-owners/ }).click();
  const panel = page.getByTestId('co-owner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('co-owner-accepted-list')).toContainText('Jamie Chen');
  await expect(page.getByTestId('co-owner-accepted-row')).toContainText('Co-owner');
  await expect(page.getByTestId('co-owner-pending-list')).toContainText('Pending invites');
  await expect(panel.getByTestId('invite-channel-whatsapp')).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
  const channelOrder = await panel.getByTestId('invite-contact-field').locator('[role="radio"]').allTextContents();
  expect(channelOrder).toEqual(['WhatsApp', 'QR Code', 'Email']);
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByTestId('invite-channel-email').click();
  await panel.getByRole('textbox', { name: 'Email Address' }).fill('ana@example.com');
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('co-owner-pending-row')).toContainText('Ana Forshaw');
  await expect(page.getByTestId('co-owner-pending-row')).toContainText('Invite created');
  await expect(page.getByTestId('co-owner-notice')).toContainText(/Mail opened|Mail did not open|invite was not sent/i);
  await expect(page.getByTestId('co-owner-notice')).not.toContainText('Invite sent');
  await expect(page.getByTestId('co-owner-accepted-row')).toContainText('Jamie Chen');
  const cancel = page.getByRole('button', { name: 'Cancel' });
  if (await cancel.count()) {
    await expect(cancel.first()).toBeVisible();
  }
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-co-owner-panel.png`, fullPage: true });
});

async function stubLiveCoOwnerInvite(page: import('@playwright/test').Page, accept: { status: number; body: Record<string, unknown> }) {
  await page.addInitScript((payload) => {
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
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('open_magic_invite') || url.includes('peek_magic_invite')) {
        return new Response(JSON.stringify({
          status: 'open',
          home_name: 'Chelsea apartment',
          address: '412 West 22nd Street, Apt 4B',
          helper_name: 'Ana Forshaw',
          role_label: 'co_owner',
          language: 'en',
          contact: '5083082958',
          expires_at: '2027-01-05T00:30:19.000Z',
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('accept-magic-invite')) {
        await new Promise((resolve) => setTimeout(resolve, payload.status === 200 ? 800 : 0));
        return new Response(JSON.stringify(payload.body), {
          status: payload.status,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/rpc/my_homes')) {
        return new Response(JSON.stringify([{
          id: 'home-1',
          name: 'Chelsea apartment',
          address: '412 West 22nd Street, Apt 4B',
          role: 'co_owner',
          is_owner: false,
          recovery_key: null,
        }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/rpc/member_pull')) {
        return new Response(JSON.stringify({
          home: { id: 'home-1', name: 'Chelsea apartment', address: '412 West 22nd Street, Apt 4B', phone: '', updated_at: '2026-12-22T01:00:00.000Z' },
          records: [],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return original(input, init);
    };
  }, accept);
}

test('a live co-owner invite joins in one tap with no extra sign-in screen', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, {
    status: 200,
    body: {
      ok: true,
      status: 'accepted',
      home_id: 'home-1',
      role: 'co_owner',
      email: 'coowner-inv-1@invite.homebook.local',
      token_hash: null,
      already_signed_in: true,
    },
  });
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page.getByTestId('invite-joined-homescreen')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'You joined Chelsea apartment' })).toBeVisible();
  await expect(page.getByTestId('co-owner-joining')).toHaveCount(0);
  await expect(page.getByTestId('invite-loading')).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('invite-joined-homescreen')).toBeVisible();
  await expect(page.getByTestId('co-owner-sign-in-required')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Join as co-owner' })).toHaveCount(0);
  await expect(page.getByTestId('invite-email-input')).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${test.info().project.name}-co-owner-joining.png`, fullPage: true });
});

test('an already-used co-owner invite is rejected and offers sign-in', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, {
    status: 410,
    body: { ok: false, error: 'This invite has already been used.' },
  });
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page.getByTestId('invite-accept-error')).toHaveText('This invite has already been used.');
  await expect(page.getByTestId('invite-retry-co-owner')).toBeVisible();
  await expect(page.getByTestId('invite-used-sign-in')).toBeVisible();
  await expect(page.getByTestId('co-owner-sign-in-required')).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${test.info().project.name}-co-owner-used.png`, fullPage: true });
});

test('WhatsApp co-owner invite works for a new number and for a number invited before', async ({ page }) => {
  await openDemo(page);
  const nav = page.locator(test.info().project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: /Co-owners/ }).click();
  const panel = page.getByTestId('co-owner-panel');
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByRole('textbox', { name: 'Phone number' }).fill('5083082958');
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('co-owner-share')).toBeVisible();
  await expect(page.getByTestId('co-owner-notice')).toContainText(/WhatsApp opened|WhatsApp did not open|not sent/i);
  await expect(panel).not.toContainText('isn’t on the home');
  await expect(panel).not.toContainText("isn't on the home");
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByRole('textbox', { name: 'Phone number' }).fill('5083082958');
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('co-owner-pending-row')).toHaveCount(2);
  await expect(page.getByTestId('co-owner-pending-list')).toContainText('Ana Forshaw');
  await expect(panel.locator('.notice')).toHaveCount(1);
  await expect(panel.locator('.notice')).not.toContainText('on the home');
});

test('provider WhatsApp invite accepts a phone that is not already on the home', async ({ page }) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await sheet.getByLabel('Name').fill('Riley Chen');
  await sheet.getByRole('textbox', { name: 'Phone number' }).fill('6465550199');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-whatsapp-ready')).toBeVisible();
  await expect(sheet).not.toContainText('on the home');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.goto('/homebook-prototype/#/people?invite=1');
  const again = page.getByTestId('magic-invite-sheet');
  await again.getByLabel('Name').fill('Riley Chen');
  await again.getByRole('textbox', { name: 'Phone number' }).fill('6465550199');
  await again.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-whatsapp-ready')).toBeVisible();
});

test('QR invite sits between WhatsApp and Email and creates a scannable co-owner code', async ({ page }) => {
  await openDemo(page);
  const nav = page.locator(test.info().project.name.includes('desktop') ? '.sidebar' : '.bottom-nav');
  await nav.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: /Co-owners/ }).click();
  const panel = page.getByTestId('co-owner-panel');
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByTestId('invite-channel-qr').click();
  await expect(panel.getByTestId('invite-qr-hint')).toBeVisible();
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  await expect(page.getByTestId('invite-qr-image')).toBeVisible();
  await expect(page.getByTestId('invite-url-text')).toContainText('#/invite/');
  const firstUrl = await page.getByTestId('invite-url-text').innerText();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  await expect(page.getByTestId('invite-qr-image')).toBeVisible();
  await expect(page.getByTestId('invite-url-text')).toHaveText(firstUrl);
});

test('provider QR invite stays on one code', async ({ page }) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await sheet.getByLabel('Name').fill('Riley Chen');
  await sheet.getByTestId('invite-channel-qr').click();
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  await expect(page.getByTestId('invite-qr-image')).toBeVisible();
  const firstUrl = await page.getByTestId('invite-url-text').innerText();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('invite-qr-image')).toBeVisible();
  await expect(page.getByTestId('invite-url-text')).toHaveText(firstUrl);
});

test('accepting a demo invite offers Home Screen install steps on a phone', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes('iphone'), 'Home Screen prompt is for the phone browser');
  await page.goto('/homebook-prototype/#/invite/demo-helper-maria');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
  await expect(page.getByTestId('invite-homescreen-prompt')).toBeVisible();
  await expect(page.getByTestId('invite-homescreen-prompt')).toContainText('Add Homebook to your Home Screen');
  await expect(page.getByTestId('invite-homescreen-prompt')).toContainText('https://4lex-4shaw.github.io/homebook-prototype/');
  await expect(page.getByTestId('invite-homescreen-prompt')).toContainText('separate sign-ins');
});

test('demo helper invite still opens the packet', async ({ page }) => {
  await page.goto('/homebook-prototype/#/invite/demo-helper-maria');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
});
