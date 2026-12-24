import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

const provider = {
  id: 'sp-anabanana',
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

async function stubOwnerHome(page: import('@playwright/test').Page, options: { gate?: 'no_email' | 'ok'; dualRole?: boolean } = {}) {
  await page.addInitScript((seed) => {
    const user = {
      id: '099f4902-105f-4c06-b7cd-fa54e4f4f877',
      email: 'alex@example.com',
      user_metadata: { full_name: 'Alex Forshaw' },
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
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'owner-recovery-key-22',
      homeId: 'home-fulton',
      role: 'customer',
      isOwner: true,
      spId: null,
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '',
      profileUpdatedAt: '2026-12-24T19:19:05.000Z',
      tombstones: [],
    }));
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1,
      persona: 'customer',
      activeSpId: 'sp-anabanana',
      items: [],
      threads: [{ id: 'thread-sp-anabanana', spId: 'sp-anabanana', clientId: 'home' }],
      messages: [],
      visits: [],
      notifications: [],
      sentPackets: [],
      dismissedOffers: [],
      voiceNotes: [],
      kbProposals: [],
      providers: [seed.provider],
      appointments: [],
      rooms: [],
      emergency: [],
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) {
        const homes = [{
          id: 'home-fulton',
          name: '130 Fulton St',
          address: '130 Fulton St',
          role: 'customer',
          is_owner: true,
          sp_id: null,
          recovery_key: 'owner-recovery-key-22',
        }];
        if (seed.dualRole) {
          homes.push({
            id: 'home-fulton',
            name: '130 Fulton St',
            address: '130 Fulton St',
            role: 'provider',
            is_owner: false,
            sp_id: 'sp-anabanana',
            recovery_key: null,
          });
        }
        return json(homes);
      }
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        return json({
          home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '', updated_at: '2026-12-24T19:19:05.000Z' },
          records: [{
            kind: 'provider',
            id: 'sp-anabanana',
            payload: seed.provider,
            updated_at: '2026-12-24T19:19:05.000Z',
            deleted_at: null,
          }],
        });
      }
      if (url.includes('/rpc/list_home_messages')) return json([]);
      if (url.includes('/rpc/thread_gate')) {
        if (seed.gate === 'ok') {
          return json({ code: 'ok', email: '', email_error: '', email_sent: true, member: true });
        }
        return json({ code: 'no_email', email: '', email_error: '', email_sent: false, member: false });
      }
      if (url.includes('/rpc/post_home_message')) return json(null);
      if (url.includes('/rpc/accept_invites') || url.includes('/rpc/my_join_requests') || url.includes('/rpc/my_transfer_offers')) return json([]);
      if (url.includes('supabase.co')) return json([]);
      return original(input, init);
    };
  }, { provider, gate: options.gate ?? 'no_email', dualRole: options.dualRole === true });
}

test('a blocked owner message shows why it stayed on this device', async ({ page }, testInfo) => {
  await stubOwnerHome(page, { gate: 'no_email' });
  await page.goto('/homebook-prototype/#/messages/thread-sp-anabanana');
  await expect(page.getByTestId('rich-thread')).toBeVisible();
  await page.getByLabel('Message Ana').fill('Test');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Test')).toBeVisible();
  await expect(page.locator('.v3-bubble-author.mine')).toContainText('phone or QR invite');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/message-blocked-reason-iphone.png`, fullPage: true });
  }
});

test('the role toggle opens Provider mode on the same home', async ({ page }, testInfo) => {
  await stubOwnerHome(page, { gate: 'ok', dualRole: true });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('role-toggle')).toBeVisible();
  await page.getByTestId('role-toggle').click();
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await expect(page.getByRole('link', { name: 'Homes' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'People' })).toHaveCount(0);
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/provider-mode-toggle-iphone.png`, fullPage: true });
  }
});

test('a signed-in provider invite joins without another packet confirmation', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const user = {
      id: 'provider-user',
      email: 'ana@example.com',
      user_metadata: { full_name: 'Ana Banana' },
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
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('open_magic_invite') || url.includes('peek_magic_invite')) {
        return json({
          status: 'open',
          home_id: 'home-fulton',
          home_name: '130 Fulton St',
          address: '130 Fulton St',
          helper_name: 'Ana Banana',
          role_label: 'House manager',
          language: 'en',
          contact: '5083082958',
          sp_id: 'sp-anabanana',
          expires_at: '2027-01-07T00:00:00.000Z',
        });
      }
      if (url.includes('/rpc/accept_magic_invite')) return json({ ok: true, home_id: 'home-fulton', sp_id: 'sp-anabanana' });
      if (url.includes('/rpc/my_homes')) {
        return json([{
          id: 'home-fulton',
          name: '130 Fulton St',
          address: '130 Fulton St',
          role: 'provider',
          is_owner: false,
          sp_id: 'sp-anabanana',
          recovery_key: null,
        }]);
      }
      if (url.includes('/rpc/provider_pull')) {
        return json({
          home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '', updated_at: '2026-12-24T19:19:05.000Z' },
          records: [],
        });
      }
      if (url.includes('/rpc/list_home_messages')) return json([]);
      if (url.includes('/rpc/accept_invites') || url.includes('/rpc/my_join_requests') || url.includes('/rpc/my_transfer_offers')) return json([]);
      if (url.includes('supabase.co')) return json([]);
      return original(input, init);
    };
  });
  await page.goto('/homebook-prototype/#/invite/provider-qr-token');
  await expect(page.getByTestId('home-topbar-role')).toHaveText('Provider');
  await expect(page.getByRole('link', { name: 'Today' })).toBeVisible();
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/provider-invite-joined-iphone.png`, fullPage: true });
  }
});
