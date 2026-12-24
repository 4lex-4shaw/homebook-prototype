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
      const calls = window as unknown as { inviteCalls?: string[] };
      calls.inviteCalls = [...(calls.inviteCalls ?? []), url];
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

const accepted = {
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
};

const isIphone = () => test.info().project.name.includes('iphone');

function acceptCalls(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { inviteCalls?: string[] }).inviteCalls?.filter((url) => url.includes('accept-magic-invite')).length ?? 0);
}

async function standalone(page: import('@playwright/test').Page) {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
}

test('an iPhone browser shows the Home Screen steps first and keeps the invite unused', async ({ page }) => {
  test.skip(!isIphone(), 'Home Screen steps are for the iPhone browser');
  await stubLiveCoOwnerInvite(page, accepted);
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page.getByTestId('invite-homescreen-first')).toContainText('Put Chelsea apartment on your Home Screen');
  await expect(page.getByTestId('invite-homescreen-steps')).toContainText('Add to Home Screen');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  expect(await acceptCalls(page)).toBe(0);
});

test('an invite opened from the Home Screen icon joins once and lands on the home', async ({ page }) => {
  test.skip(!isIphone(), 'The icon is an iPhone app');
  await standalone(page);
  await stubLiveCoOwnerInvite(page, accepted);
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByText('Chelsea apartment').first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await acceptCalls(page)).toBe(1);
});

test('joining in this browser accepts the invite once', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, accepted);
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  if (isIphone()) {
    await page.getByTestId('invite-use-browser').click();
    await expect(page.getByTestId('invite-joined-homescreen')).toContainText('You joined Chelsea apartment');
  } else {
    await expect(page).toHaveURL(/#\/$/);
  }
  await page.waitForTimeout(1500);
  expect(await acceptCalls(page)).toBe(1);
});

test('joining a second home does not carry the first home over', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, accepted);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: '', homeId: 'home-first', name: 'First home', address: '1 First St', phone: '9175550148',
      profileUpdatedAt: '2026-12-24T12:00:00.000Z', tombstones: [], role: 'co_owner', isOwner: false, coOwner: true,
    }));
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1, persona: 'customer', activeSpId: '', items: [], threads: [], messages: [], visits: [],
      notifications: [], sentPackets: [], dismissedOffers: [], voiceNotes: [], kbProposals: [],
      providers: [{ id: 'sp-first', name: 'First Home Cleaner', kind: 'cleaner', trade: 'cleaner', phone: '5085550111', email: '', active: true, bookable: true, rate: 0 }],
      appointments: [], rooms: [], emergency: [],
    }));
  });
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  if (isIphone()) {
    await page.getByTestId('invite-use-browser').click();
    await page.getByRole('button', { name: 'Continue in this browser' }).click();
  }
  await expect(page).toHaveURL(/#\/$/);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('homebook.home.meta.v1') ?? '{}').homeId)).toBe('home-1');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => localStorage.getItem('homebook.home.v1'))).not.toContain('First Home Cleaner');
});

test('a removed co-owner does not rejoin by opening the icon again', async ({ page }) => {
  test.skip(!isIphone(), 'The icon is an iPhone app');
  await standalone(page);
  await stubLiveCoOwnerInvite(page, accepted);
  await page.addInitScript(() => {
    localStorage.setItem('homebook.claimedInvites.v1', JSON.stringify([{ token: 'live-co-owner-token', homeId: 'home-removed' }]));
    const session = JSON.stringify({
      access_token: 'test-access-token', refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'user-ana', email: 'ana@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-22T00:00:00.000Z' },
    });
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function read(key: string) {
      return /^sb-.*-auth-token$/.test(key) ? session : getItem.call(this, key);
    };
  });
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await expect(page.getByRole('heading', { name: 'This invite no longer works' })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await acceptCalls(page)).toBe(0);
});

test('a new invite link is not replaced by an older saved invite', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, { status: 500, body: { ok: false, error: 'Try again.' } });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('homebook.pendingInvite.v1', 'older-invite-token');
    const now = Math.floor(Date.now() / 1000);
    const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, '');
    const session = JSON.stringify({
      access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: 'user-ana', exp: now + 3600 })}.sig`,
      refresh_token: 'refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      user: { id: 'user-ana', email: 'ana@example.com', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-22T00:00:00.000Z' },
    });
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function read(key: string) {
      return /^sb-.*-auth-token$/.test(key) ? session : getItem.call(this, key);
    };
  });
  const visited: string[] = [];
  page.on('framenavigated', (frame) => visited.push(frame.url()));
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/live-co-owner-token$/);
  expect(visited.filter((url) => url.includes('older-invite-token'))).toEqual([]);
});

test('a live co-owner invite joins in one tap with no extra sign-in screen', async ({ page }) => {
  await stubLiveCoOwnerInvite(page, accepted);
  await page.goto('/homebook-prototype/#/invite/live-co-owner-token');
  if (isIphone()) await page.getByTestId('invite-use-browser').click();
  await expect(page.getByTestId('co-owner-joining')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Joining Chelsea apartment…' })).toBeVisible();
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
  if (isIphone()) await page.getByTestId('invite-use-browser').click();
  await expect(page.getByTestId('invite-accept-error')).toHaveText('This invite has already been used.');
  await expect(page.getByTestId('invite-retry-co-owner')).toHaveCount(0);
  await expect(page.getByTestId('invite-used-sign-in')).toBeVisible();
  await expect(page.getByTestId('co-owner-sign-in-required')).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${test.info().project.name}-co-owner-used.png`, fullPage: true });
});

async function stubSignedInOwner(page: import('@playwright/test').Page, pending: { coInvites?: unknown[]; helperInvites?: unknown[]; providers?: unknown[] } = {}) {
  await page.addInitScript((seed) => {
    const user = { id: 'owner-1', email: 'owner@example.com', user_metadata: { full_name: 'Alex Owner' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' };
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user,
    };
    localStorage.setItem('sb-ffhmsxgqzmljpyyidfrz-auth-token', JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'owner-recovery-key',
      homeId: 'home-1',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '9175550148',
      profileUpdatedAt: '2026-12-24T12:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    }));
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1, persona: 'customer', activeSpId: '', items: [], threads: [], messages: [], visits: [],
      notifications: [], sentPackets: [], dismissedOffers: [], voiceNotes: [], kbProposals: [],
      providers: seed.providers || [], appointments: [], rooms: [], emergency: [],
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) return json([{ id: 'home-1', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'customer', is_owner: true, recovery_key: 'owner-recovery-key' }]);
      if (url.includes('/rpc/home_pull')) {
        const records = (seed.providers || []).map((provider) => ({ kind: 'provider', id: (provider as { id: string }).id, payload: provider, updated_at: '2026-12-24T12:00:00.000Z', deleted_at: null }));
        return json({ home: { id: 'home-1', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', updated_at: '2026-12-24T12:00:00.000Z' }, records });
      }
      if (url.includes('/rpc/home_push')) return json({ ok: true });
      if (url.includes('/rpc/list_co_owner_invites')) return json(seed.coInvites || []);
      if (url.includes('/rpc/list_co_owners')) return json([]);
      if (url.includes('/rpc/list_helper_invites')) return json(seed.helperInvites || []);
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/functions/v1/magic-invite')) {
        const body = init?.body ? JSON.parse(String(init.body)) as { contact?: string; role?: string } : {};
        return json({
          ok: true,
          token: `signed-${body.role || 'invite'}-${body.contact || 'contact'}`,
          url: `${location.origin}/homebook-prototype/#/invite/signed-invite`,
          expires_at: '2027-01-07T00:00:00.000Z',
          emailed: false,
          channel: 'whatsapp',
        });
      }
      if (url.includes('supabase.co')) return json([]);
      return original(input, init);
    };
  }, pending);
}

test('signed-in owner WhatsApp invite to 5083082958 succeeds for a co-owner and a provider', async ({ page }, testInfo) => {
  await stubSignedInOwner(page, {
    coInvites: [{ id: 'inv-1', name: 'Ana Forshaw', contact: '5083082958', created_at: '2026-12-24T16:10:52.000Z', expires_at: '2027-01-07T16:10:52.000Z' }],
    helperInvites: [{ id: 'h1', name: 'Ana Forshaw', contact: '5083082958', role: 'Cleaner', created_at: '2026-12-24T16:10:52.000Z' }],
    providers: [{ id: 'sp-ana', name: 'Ana Forshaw', kind: 'cleaner', trade: 'cleaner', phone: '5083082958', email: '', active: true, bookable: true, rate: 0 }],
  });
  await page.goto('/homebook-prototype/#/people?tab=coowners');
  const panel = page.getByTestId('co-owner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('co-owner-pending-row')).toContainText('5083082958');
  await panel.getByLabel('Co-owner name').fill('Ana Forshaw');
  await panel.getByRole('textbox', { name: 'Phone number' }).fill('5083082958');
  await panel.getByRole('button', { name: 'Invite co-owner' }).click();
  await expect(page.getByTestId('co-owner-share')).toBeVisible();
  await expect(page.getByTestId('co-owner-notice')).toContainText(/WhatsApp opened|WhatsApp did not open|not sent/i);
  await expect(panel).not.toContainText('not on this account');
  await expect(panel).not.toContainText('on the home');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/signed-in-whatsapp-invite-iphone.png`, fullPage: true });
  }

  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await sheet.getByLabel('Name').fill('Ana Forshaw');
  await sheet.getByRole('textbox', { name: 'Phone number' }).fill('5083082958');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-whatsapp-ready')).toBeVisible();
  await expect(sheet).not.toContainText('not on this account');
  await expect(sheet).not.toContainText('on the home');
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
  await expect(page.getByTestId('invite-homescreen-prompt')).toContainText('Open the new Homebook icon');
  await expect(page.getByTestId('invite-homescreen-prompt')).toContainText('separate sign-in for icons');
});

test('demo helper invite still opens the packet', async ({ page }) => {
  await page.goto('/homebook-prototype/#/invite/demo-helper-maria');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
});
