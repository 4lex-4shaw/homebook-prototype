import { expect, test, type Page } from '@playwright/test';

const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

const ownerUser = {
  id: 'owner-1',
  email: 'owner@example.com',
  email_confirmed_at: '2026-12-01T00:00:00Z',
  identities: [{ provider: 'email' }],
  user_metadata: { full_name: 'Alex Owner' },
  app_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const ownerHome = {
  id: 'home-fulton',
  name: '130 Fulton St',
  address: '130 Fulton St',
  phone: '9175550148',
  role: 'customer',
  is_owner: true,
  recovery_key: 'ownerrecoverykey000001',
};

async function stubOwner(page: Page, options: { completed: boolean; firstHome?: boolean }) {
  await page.addInitScript(({ AUTH_KEY, ownerUser, ownerHome, completed, firstHome }) => {
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: ownerUser,
    };
    localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'ownerrecoverykey000001',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '9175550148',
      role: 'customer',
      isOwner: true,
      profileUpdatedAt: '2026-12-24T12:00:00.000Z',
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
      ownerProfile: { name: 'Alex Owner', phone: '9175550148', email: 'owner@example.com', venmo: '', zelle: '', nickname: '130 Fulton St', entryNote: '' },
    }));
    if (firstHome) sessionStorage.setItem('homebook.firstHomeSession', '1');
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(ownerUser);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) return json([ownerHome]);
      if (url.includes('/rpc/my_owner_setup_pending')) return json(false);
      if (url.includes('/rpc/my_account_onboarding') || url.includes('/rpc/complete_account_onboarding')) {
        return json({ completed, has_membership: true, has_provider_profile: false, established: true });
      }
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        return json({ home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', updated_at: '2026-12-24T12:00:00.000Z' }, records: [] });
      }
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rest/v1/') || url.includes('/rpc/')) return json([]);
      return original(input, init);
    };
  }, { AUTH_KEY, ownerUser, ownerHome, completed: options.completed, firstHome: Boolean(options.firstHome) });
}

test('returning owner with empty device storage skips the first-run checklist', async ({ page }) => {
  await stubOwner(page, { completed: true });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('own-home')).toBeVisible();
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  await expect(page.getByTestId('quick-setup')).toHaveCount(0);
  await expect(page.getByText('Three things to start')).toHaveCount(0);
  await expect(page.getByText('How will you use Homebook?')).toHaveCount(0);
});

test('new owner still sees the first-run checklist once', async ({ page }) => {
  await stubOwner(page, { completed: false, firstHome: true });
  await page.goto('/homebook-prototype/#/');
  await expect(page.getByTestId('own-home')).toBeVisible();
  await expect(page.getByTestId('quick-setup')).toBeVisible();
  await expect(page.getByText('Three things to start')).toBeVisible();
  await page.getByTestId('quick-setup').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByTestId('quick-setup')).toHaveCount(0);
});
