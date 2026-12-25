import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';
const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';
const FULTON = 'c56fe44e-130f-ulton-0000-000000000001';
const OTHER = 'ca2845ea-home-0000-0000-000000000002';
const ANA_SP = 'sp-anabanana-my1y3hx3';

const provider = {
  id: ANA_SP,
  name: 'Ana Banana',
  kind: 'house_manager',
  service: 'House manager',
  bio: '',
  rate: 0,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '5083082958',
  email: '',
  active: true,
  bookable: true,
  color: '#165B33',
  slotTemplates: [],
};

async function stubSignedIn(
  page: import('@playwright/test').Page,
  seed: {
    userId: string;
    email: string;
    name: string;
    meta: Record<string, unknown>;
    homes: Record<string, unknown>[];
    persona?: 'customer' | 'provider';
    pendingInvite?: string;
    signedOut?: boolean;
  },
) {
  await page.addInitScript(({ seed, AUTH_KEY, FULTON, OTHER, provider }) => {
    const user = {
      id: seed.userId,
      email: seed.email,
      user_metadata: { full_name: seed.name },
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
    if (!seed.signedOut) localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    if (!localStorage.getItem('homebook.home.meta.v1')) {
      localStorage.setItem('homebook.mode', 'home');
      localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
        phone: '',
        profileUpdatedAt: '2026-12-24T19:19:05.000Z',
        tombstones: [],
        ...seed.meta,
      }));
      localStorage.setItem('homebook.home.v1', JSON.stringify({
        version: 1,
        persona: seed.persona || 'customer',
        activeSpId: seed.persona === 'provider' ? provider.id : '',
        items: [],
        threads: [],
        messages: [],
        visits: [],
        notifications: [],
        sentPackets: [],
        dismissedOffers: [],
        voiceNotes: [],
        kbProposals: [],
        providers: [provider],
        appointments: [],
        rooms: [],
        emergency: [],
      }));
      if (seed.pendingInvite) localStorage.setItem('homebook.pendingInvite.v1', seed.pendingInvite);
    }
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (seed.signedOut && url.includes('/rpc/')) return json({ message: 'permission denied for function' }, 401);
      if (url.includes('/rpc/my_homes')) return json(seed.homes);
      if (url.includes('/rpc/my_provider_account')) return json({ id: 'acct-1', share_code: 'sharecode12345', email: '', phone: '', profile: {} });
      if (url.includes('/rpc/ensure_provider_account')) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        return json({ id: 'acct-1', share_code: 'sharecode12345', email: body.p_email, phone: body.p_phone, profile: body.p_profile });
      }
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        let homeId = FULTON;
        let name = '130 Fulton St';
        try {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          if (body.p_home_id) homeId = body.p_home_id;
          if (body.p_key === 'ownerKeyOlderHomeNameHome') {
            homeId = OTHER;
            name = 'Home';
          }
        } catch { /* ignore */ }
        if (homeId === OTHER) name = 'Home';
        return json({
          home: { id: homeId, name, address: name, phone: '', updated_at: '2026-12-24T19:19:05.000Z' },
          records: [{ kind: 'provider', id: provider.id, payload: provider, updated_at: '2026-12-24T19:19:05.000Z', deleted_at: null }],
        });
      }
      if (url.includes('open_magic_invite') || url.includes('peek_magic_invite')) return json({ status: 'expired' });
      if (url.includes('/rpc/home_push') || url.includes('/rpc/member_push')) return json({ ok: true });
      if (url.includes('/rpc/accept_invites') || url.includes('/rpc/my_join_requests') || url.includes('/rpc/my_transfer_offers') || url.includes('/rpc/list_home_messages')) return json([]);
      if (url.includes('/rpc/thread_gate')) return json({ code: 'ok', email: '', email_error: '', email_sent: true, member: true });
      if (url.includes('supabase.co')) return json([]);
      return original(input, init);
    };
  }, { seed, AUTH_KEY, FULTON, OTHER, provider });
}

test('Ana can cycle Co-owner and Provider on 130 Fulton St', async ({ page }, testInfo) => {
  await stubSignedIn(page, {
    userId: '13cb45ff-7a19-4087-97d8-81acde664c06',
    email: 'ana@example.com',
    name: 'Ana Forshaw',
    meta: { key: '', homeId: FULTON, role: 'co_owner', isOwner: false, coOwner: true, name: '130 Fulton St', address: '130 Fulton St' },
    homes: [
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'co_owner', is_owner: false, sp_id: null, recovery_key: null },
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'provider', is_owner: false, sp_id: ANA_SP, recovery_key: null },
    ],
  });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await expect(page).toHaveURL(/#\/sp/);
  await expect(page.getByText('Ana Banana')).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/ana-coowner-to-provider-iphone.png`, fullPage: true });
  }
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByTestId('own-home')).toBeVisible();
  await expect(page.locator('#root')).not.toBeEmpty();
  if (testInfo.project.name.includes('iphone')) {
    await page.screenshot({ path: `${artifacts}/ana-provider-to-coowner-iphone.png`, fullPage: true });
  }
});

test('an owner with two homes can select each home after cycling through Provider', async ({ page }, testInfo) => {
  await stubSignedIn(page, {
    userId: '099f4902-105f-4c06-b7cd-fa54e4f4f877',
    email: 'alex@example.com',
    name: 'Alex Forshaw',
    meta: { key: 'ownerKeyFulton130FultonSt', homeId: FULTON, role: 'customer', isOwner: true, name: '130 Fulton St', address: '130 Fulton St' },
    homes: [
      { id: OTHER, name: 'Home', address: 'Home', role: 'customer', is_owner: true, sp_id: null, recovery_key: 'ownerKeyOlderHomeNameHome' },
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'customer', is_owner: true, sp_id: null, recovery_key: 'ownerKeyFulton130FultonSt' },
    ],
  });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByRole('button', { name: 'Home · Owner' })).toBeVisible();
  await expect(page.getByRole('button', { name: '130 Fulton St · Owner' })).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/owner-two-homes-chooser-iphone.png`, fullPage: true });
  }
  await page.getByRole('button', { name: '130 Fulton St · Owner' }).click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByRole('button', { name: 'Home · Owner' })).toBeVisible();
  await page.getByRole('button', { name: 'Home · Owner' }).click();
  await expect(page.getByRole('heading', { name: 'Home', exact: true })).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByRole('button', { name: '130 Fulton St · Owner' })).toBeVisible();
  await page.getByRole('button', { name: '130 Fulton St · Owner' }).click();
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    await page.screenshot({ path: `${artifacts}/owner-reselect-fulton-iphone.png`, fullPage: true });
  }
});

test('profile can switch roles and lists every home on the account', async ({ page }, testInfo) => {
  await stubSignedIn(page, {
    userId: '13cb45ff-7a19-4087-97d8-81acde664c06',
    email: 'ana@example.com',
    name: 'Ana Forshaw',
    meta: { key: '', homeId: FULTON, role: 'co_owner', isOwner: false, coOwner: true, name: '130 Fulton St', address: '130 Fulton St' },
    homes: [
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'co_owner', is_owner: false, sp_id: null, recovery_key: null },
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'provider', is_owner: false, sp_id: ANA_SP, recovery_key: null },
    ],
  });
  await page.goto('/homebook-prototype/#/profile');
  await expect(page.getByTestId('role-toggle')).toBeVisible();
  await expect(page.getByTestId('profile-homes')).toBeVisible();
  await expect(page.getByTestId('profile-home-row')).toHaveCount(2);
  await expect(page.getByTestId('profile-homes')).toContainText('Owner');
  await expect(page.getByTestId('profile-homes')).toContainText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/profile-role-toggle-iphone.png`, fullPage: true });
  }
});

test('a leftover ended invite does not trap Provider to Co-owner cycling', async ({ page }) => {
  await stubSignedIn(page, {
    userId: '13cb45ff-7a19-4087-97d8-81acde664c06',
    email: 'ana@example.com',
    name: 'Ana Forshaw',
    meta: { key: '', homeId: FULTON, role: 'co_owner', isOwner: false, coOwner: true, name: '130 Fulton St', address: '130 Fulton St' },
    homes: [
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'co_owner', is_owner: false, sp_id: null, recovery_key: null },
      { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'provider', is_owner: false, sp_id: ANA_SP, recovery_key: null },
    ],
    pendingInvite: 'leftover-ended-token',
  });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('own-home')).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await expect(page.getByTestId('own-home')).toBeVisible();
});

const ownerOnly = {
  userId: '13cb45ff-7a19-4087-97d8-81acde664c06',
  email: 'ana@example.com',
  name: 'Ana Forshaw',
  meta: { key: '', homeId: FULTON, role: 'co_owner', isOwner: false, coOwner: true, name: '130 Fulton St', address: '130 Fulton St' },
  homes: [
    { id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'co_owner', is_owner: false, sp_id: null, recovery_key: null },
  ],
};

test('an invited owner with no provider homes can set up a provider profile and return', async ({ page }) => {
  await stubSignedIn(page, ownerOnly);
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  const target = await page.getByTestId('role-toggle').boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(44);
  expect(target?.width).toBeGreaterThanOrEqual(44);
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('unattached-provider')).toBeVisible();
  await expect(page.getByTestId('signed-out-notice')).toHaveCount(0);
  await page.getByRole('link', { name: 'Your provider profile and QR' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Ana Forshaw');
  await page.getByRole('button', { name: 'Cleaner', exact: true }).click();
  await page.getByTestId('signup-phone').fill('5083082958');
  await page.getByRole('button', { name: 'Save provider profile' }).click();
  await expect(page.getByTestId('provider-qr-image')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('own-home')).toBeVisible();
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
});

test('the Owner pill on the profile page switches roles', async ({ page }) => {
  await stubSignedIn(page, ownerOnly);
  await page.goto('/homebook-prototype/#/profile');
  await page.getByTestId('profile-role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await expect(page).toHaveURL(/#\/sp/);
});

test('a phone that lost its session still switches roles and asks for sign-in', async ({ page }) => {
  await stubSignedIn(page, { ...ownerOnly, signedOut: true });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('signed-out-notice')).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Owner');
  await expect(page.getByTestId('own-home')).toBeVisible();
});

test('a provider with no owner homes reaches the add-home view and returns to the client home', async ({ page }) => {
  await stubSignedIn(page, {
    ...ownerOnly,
    persona: 'provider',
    meta: { key: '', homeId: FULTON, role: 'provider', isOwner: false, spId: ANA_SP, name: '130 Fulton St', address: '130 Fulton St' },
    homes: [{ id: FULTON, name: '130 Fulton St', address: '130 Fulton St', role: 'provider', is_owner: false, sp_id: ANA_SP, recovery_key: null }],
  });
  await page.goto('/homebook-prototype/#/sp');
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('unattached-owner')).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await expect(page.getByText('Ana Banana')).toBeVisible();
});
