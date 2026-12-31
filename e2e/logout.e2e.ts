import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';
const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

type PersonaSeed = {
  id: string;
  path: string;
  user: Record<string, unknown>;
  meta: Record<string, unknown>;
  persona: 'customer' | 'provider';
  homes: Record<string, unknown>[];
  phoneGate?: boolean;
};

const personas: PersonaSeed[] = [
  {
    id: 'owner',
    path: '/homebook-prototype/#/profile',
    persona: 'customer',
    user: { id: 'owner-1', email: 'owner@example.com', email_confirmed_at: '2026-12-01T00:00:00Z', identities: [{ provider: 'email' }], user_metadata: { full_name: 'Alex Owner' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' },
    meta: { key: 'owner-recovery-key', homeId: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'customer', isOwner: true },
    homes: [{ id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'customer', is_owner: true, recovery_key: 'owner-recovery-key' }],
  },
  {
    id: 'co-owner',
    path: '/homebook-prototype/#/profile',
    persona: 'customer',
    user: { id: 'co-owner-1', email: 'coowner@example.com', email_confirmed_at: '2026-12-01T00:00:00Z', identities: [{ provider: 'email' }], user_metadata: { full_name: 'Jamie Owner' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' },
    meta: { key: '', homeId: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'co_owner', isOwner: false, coOwner: true },
    homes: [{ id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'co_owner', is_owner: false, recovery_key: null }],
  },
  {
    id: 'cleaner',
    path: '/homebook-prototype/#/sp/profile',
    persona: 'provider',
    user: { id: 'cleaner-1', email: 'cleaner@example.com', email_confirmed_at: '2026-12-01T00:00:00Z', identities: [{ provider: 'email' }], user_metadata: { full_name: 'Maria Cleaner' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' },
    meta: { key: '', homeId: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'provider', isOwner: false, spId: 'sp-cleaner' },
    homes: [{ id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'provider', is_owner: false, sp_id: 'sp-cleaner', recovery_key: null }],
  },
  {
    id: 'babysitter',
    path: '/homebook-prototype/#/sp/profile',
    persona: 'provider',
    user: { id: 'sitter-1', email: 'sitter@example.com', email_confirmed_at: '2026-12-01T00:00:00Z', identities: [{ provider: 'email' }], user_metadata: { full_name: 'Riley Sitter' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' },
    meta: { key: '', homeId: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'provider', isOwner: false, spId: 'sp-sitter' },
    homes: [{ id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'provider', is_owner: false, sp_id: 'sp-sitter', recovery_key: null }],
  },
  {
    id: 'phone-gate',
    path: '/homebook-prototype/#/',
    persona: 'customer',
    phoneGate: true,
    user: { id: 'phone-1', phone: '19175550100', identities: [{ provider: 'phone' }], user_metadata: {}, app_metadata: {}, aud: 'authenticated', role: 'authenticated' },
    meta: { key: '', homeId: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550100', role: 'customer', isOwner: true, unattached: true },
    homes: [],
  },
];

async function stubPersona(page: Page, seed: PersonaSeed) {
  await page.addInitScript(({ seed, AUTH_KEY }) => {
    if (sessionStorage.getItem('e2e.loggedOut') === '1') return;
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: seed.user,
    };
    localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      profileUpdatedAt: '2026-12-24T12:00:00.000Z',
      tombstones: [],
      ...seed.meta,
    }));
    const providerId = String(seed.meta.spId || '');
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1,
      persona: seed.persona,
      activeSpId: providerId,
      items: [],
      threads: [],
      messages: [],
      visits: [],
      notifications: [],
      sentPackets: [],
      dismissedOffers: [],
      voiceNotes: [],
      kbProposals: [],
      providers: providerId ? [{
        id: providerId,
        name: seed.id === 'babysitter' ? 'Riley Sitter' : 'Maria Cleaner',
        kind: seed.id === 'babysitter' ? 'babysitter' : 'cleaner',
        service: seed.id === 'babysitter' ? 'Babysitter' : 'Cleaner',
        bio: '',
        rate: 0,
        durationMin: 60,
        venmo: '',
        zelle: '',
        phone: '',
        email: '',
        active: true,
        bookable: true,
        color: '#165B33',
        slotTemplates: [],
      }] : [],
      appointments: [],
      rooms: [],
      emergency: [],
      ownerProfile: { name: 'Alex Owner', phone: '9175550148', email: 'owner@example.com', venmo: '', zelle: '', nickname: '130 Fulton St', entryNote: '' },
    }));
    localStorage.setItem('homebook.signupPhone', '9175550148');
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/logout')) {
        sessionStorage.setItem('e2e.loggedOut', '1');
        localStorage.removeItem(AUTH_KEY);
        return json({});
      }
      if (url.includes('/auth/v1/user')) return json(seed.user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) return json(seed.homes);
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        return json({ home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', updated_at: '2026-12-24T12:00:00.000Z' }, records: [] });
      }
      if (url.includes('/rpc/my_provider_account')) {
        return json({ id: 'acct-1', share_code: 'sharecode12345', email: '', phone: '', profile: { name: seed.id === 'babysitter' ? 'Riley Sitter' : 'Maria Cleaner', kind: seed.id === 'babysitter' ? 'babysitter' : 'cleaner' } });
      }
      if (url.includes('/rpc/ensure_provider_account')) return json({ id: 'acct-1', share_code: 'sharecode12345', email: '', phone: '', profile: {} });
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rest/v1/') || url.includes('/rpc/')) return json([]);
      return original(input, init);
    };
  }, { seed, AUTH_KEY });
}

test('email-link reload keeps the PKCE verifier and pending invite', async ({ page }) => {
  await page.addInitScript(({ AUTH_KEY }) => {
    localStorage.setItem(`${AUTH_KEY}-code-verifier`, 'pkce-verifier');
    localStorage.setItem('homebook.pendingInvite.v1', 'invite-token');
    localStorage.setItem('homebook.pendingProviderInvite.v1', 'qr-token');
  }, { AUTH_KEY });
  await page.goto('/homebook-prototype/?signin=1');
  await page.reload();
  await expect.poll(() => page.evaluate((AUTH_KEY) => localStorage.getItem(`${AUTH_KEY}-code-verifier`), AUTH_KEY)).toBe('pkce-verifier');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.pendingInvite.v1'))).toBe('invite-token');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.pendingProviderInvite.v1'))).toBe('qr-token');
});

for (const persona of personas) {
  test(`${persona.id} can log out from the account screen`, async ({ page }, testInfo) => {
    await stubPersona(page, persona);
    await page.goto(persona.path);
    if (persona.phoneGate) {
      await expect(page.getByTestId('confirmed-email-gate')).toBeVisible();
    }
    const button = page.getByTestId('log-out');
    await expect(button).toBeVisible();
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: `${artifacts}/logout_${persona.id}_${testInfo.project.name}_profile.png`, fullPage: true });
    await button.click();
    await expect(page.getByRole('dialog', { name: 'Log out of Homebook?' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Log out of Homebook?' })).toBeVisible();
    await page.screenshot({ path: `${artifacts}/logout_${persona.id}_${testInfo.project.name}_confirm.png`, fullPage: true });
    await page.getByTestId('log-out-this-device').click();
    await expect(page.getByTestId('use-phone-sign-in')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Text a code to my phone' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.home.meta.v1'))).toBeNull();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.signupPhone'))).toBeNull();
    await page.screenshot({ path: `${artifacts}/logout_${persona.id}_${testInfo.project.name}_signin.png`, fullPage: true });
  });
}
