import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const artifacts = '/opt/cursor/artifacts';
const ownerHome = {
  id: 'c56fe44e-b814-4ffa-8937-c95a383381f8',
  name: '130 Fulton St',
  address: '130 Fulton St, 6A, New York City, NY 10038',
  phone: '9174992203',
  role: 'customer',
  is_owner: true,
  recovery_key: 'ownerrecoverykey123456',
};

async function stubSignedIn(page: import('@playwright/test').Page, input: {
  mode: 'choose' | 'home';
  cachedHomeId?: string;
  myHomes: 'rate-limit' | 'owner';
  homePull?: 'missing' | 'ok';
}) {
  await page.addInitScript((seed) => {
    const user = {
      id: '099f4902-105f-4c06-b7cd-fa54e4f4f877',
      email: 'alex.forshaw@gmail.com',
      user_metadata: { phone: '9174992203' },
      app_metadata: {},
      aud: 'authenticated',
      role: 'authenticated',
    };
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user,
    };
    localStorage.setItem('sb-ffhmsxgqzmljpyyidfrz-auth-token', JSON.stringify(session));
    localStorage.setItem('homebook.signupPhone', '9174992203');
    if (seed.mode === 'home') {
      localStorage.setItem('homebook.mode', 'home');
      localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
        key: 'deletedhomekey12345678',
        homeId: seed.cachedHomeId,
        name: 'Home',
        address: 'Old address',
        phone: '9174992203',
        profileUpdatedAt: '2026-12-24T12:00:00.000Z',
        tombstones: [],
        role: 'customer',
        isOwner: true,
      }));
      localStorage.setItem('homebook.home.v1', JSON.stringify({
        version: 1, persona: 'customer', activeSpId: '', items: [], threads: [], messages: [], visits: [],
        notifications: [], sentPackets: [], dismissedOffers: [], voiceNotes: [], kbProposals: [],
        providers: [], appointments: [], rooms: [], emergency: [],
      }));
      localStorage.setItem('homebook.seenAccountHomes.v1', JSON.stringify([seed.cachedHomeId]));
    }
    const original = window.fetch.bind(window);
    window.fetch = async (request: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rpc/my_homes')) {
        if (seed.myHomes === 'rate-limit') return json({ message: 'too many requests' }, 400);
        return json([seed.ownerHome]);
      }
      if (url.includes('/rpc/home_pull')) {
        const body = init?.body ? JSON.parse(String(init.body)) as { p_key?: string } : {};
        if (seed.homePull === 'missing' && body.p_key !== seed.ownerHome.recovery_key) {
          return json({ message: 'home not found' }, 400);
        }
        return json({
          home: { id: seed.ownerHome.id, name: seed.ownerHome.name, address: seed.ownerHome.address, phone: seed.ownerHome.phone, updated_at: '2026-12-24T16:09:31.000Z' },
          records: [],
        });
      }
      if (url.includes('/rpc/')) return json([]);
      return original(request, init);
    };
  }, { ...input, ownerHome });
}

test('a rate-limited home list shows retry instead of Add your home', async ({ page }, testInfo) => {
  await stubSignedIn(page, { mode: 'choose', myHomes: 'rate-limit' });
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('heading', { name: 'Could not load your homes' })).toBeVisible();
  await expect(page.getByTestId('homes-list-retry')).toContainText('Too many attempts. Wait a bit and try again.');
  await expect(page.getByRole('heading', { name: 'Add your home' })).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-homes-list-retry.png`, fullPage: true });
});

test('a rate-limited list keeps the home already open on this phone', async ({ page }, testInfo) => {
  await stubSignedIn(page, {
    mode: 'home',
    cachedHomeId: ownerHome.id,
    myHomes: 'rate-limit',
    homePull: 'ok',
  });
  await page.addInitScript((home) => {
    const meta = JSON.parse(localStorage.getItem('homebook.home.meta.v1') || '{}') as Record<string, unknown>;
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      ...meta,
      key: home.recovery_key,
      homeId: home.id,
      name: home.name,
      address: home.address,
    }));
  }, ownerHome);
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Add your home' })).toHaveCount(0);
  await expect(page.getByText('You no longer have access to this home.')).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-kept-open-home.png`, fullPage: true });
});

test('a missing cached home opens the remaining home on the account', async ({ page }, testInfo) => {
  await stubSignedIn(page, {
    mode: 'home',
    cachedHomeId: 'ca2845ea-deleted-home',
    myHomes: 'owner',
    homePull: 'missing',
  });
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  await expect(page.getByText('You no longer have access to this home.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Add your home' })).toHaveCount(0);
  mkdirSync(artifacts, { recursive: true });
  await page.screenshot({ path: `${artifacts}/${testInfo.project.name}-reopened-remaining-home.png`, fullPage: true });
});
