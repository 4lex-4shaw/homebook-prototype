import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

const verifiedPhoneUser = {
  id: 'owner-1',
  email: 'alex.forshaw@gmail.com',
  email_confirmed_at: '2026-12-01T00:00:00Z',
  phone: '19174992203',
  phone_confirmed_at: '2026-12-31T00:00:00Z',
  identities: [{ provider: 'email' }, { provider: 'phone' }],
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const metadataPhoneUser = {
  ...verifiedPhoneUser,
  phone: undefined,
  phone_confirmed_at: undefined,
  identities: [{ provider: 'email' }],
  user_metadata: { phone: '9175550148' },
};

const ownerHome = {
  id: 'home-fulton',
  name: '130 Fulton St',
  address: '130 Fulton St',
  phone: '',
  role: 'customer',
  is_owner: true,
  recovery_key: 'ownerrecoverykey000001',
};

async function stubSignedInOwner(page: Page, user: Record<string, unknown>) {
  await page.addInitScript(({ AUTH_KEY, user, ownerHome }) => {
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user,
    };
    localStorage.removeItem('homebook.signupPhone');
    localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'ownerrecoverykey000001',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '',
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
      ownerProfile: { name: 'Alex Owner', phone: '', email: 'alex.forshaw@gmail.com', venmo: '', zelle: '', nickname: '130 Fulton St', entryNote: '' },
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) return json([ownerHome]);
      if (url.includes('/rpc/my_owner_setup_pending')) return json(false);
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        return json({ home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '', updated_at: '2026-12-24T12:00:00.000Z' }, records: [] });
      }
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rpc/readd_home_provider')) return json({ sp_id: 'sp-riley', status: 'invited' });
      if (url.includes('/rpc/create_account_invite') || url.includes('/functions/v1/magic-invite') || url.includes('/functions/v1/')) {
        return json({ ok: true, token: 'invite-token', url: 'https://example.test/invite/invite-token', emailed: true, emailError: '' });
      }
      if (url.includes('/rest/v1/') || url.includes('/rpc/')) return json([]);
      return original(input, init);
    };
  }, { AUTH_KEY, user, ownerHome });
}

async function expectInviteForm(page: Page) {
  await expect(page.getByTestId('sender-phone-gate')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Invite Owner|Send invite|Invite Co-Owner/ })).toBeVisible();
}

test('confirmed Auth phone with empty localStorage can open WhatsApp, SMS, and email invites', async ({ page }) => {
  await stubSignedInOwner(page, verifiedPhoneUser);
  await page.goto('/homebook-prototype/#/invite-person');
  await expect(page.getByTestId('invite-person-page')).toBeVisible();
  await expectInviteForm(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.signupPhone'))).toBe('19174992203');

  await page.getByLabel('Email address').fill('owner@example.com');
  await page.getByLabel('Phone number').fill('9175550199');
  await page.getByRole('button', { name: 'Invite Owner' }).click();
  await expect(page.getByTestId('invite-person-share')).toBeVisible();
  await expect(page.getByTestId('invite-share-notice')).toBeVisible();

  await page.goto('/homebook-prototype/#/invite-person');
  await expectInviteForm(page);
  await page.getByTestId('invite-channel-email').click();
  await page.getByLabel('Email address').fill('owner@example.com');
  await page.getByLabel('Phone number').fill('9175550199');
  await page.getByRole('button', { name: 'Invite Owner' }).click();
  await expect(page.getByTestId('invite-person-share')).toBeVisible();

  await page.goto('/homebook-prototype/#/people?invite=1');
  await expect(page.getByTestId('magic-invite-sheet')).toBeVisible();
  await expect(page.getByTestId('sender-phone-gate')).toHaveCount(0);
  await page.getByLabel('Name').fill('Riley Chen');
  await page.getByLabel('Phone number').fill('9175550188');
  await page.getByTestId('invite-provider-rate').fill('45');
  await page.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-whatsapp-ready')).toBeVisible();

  await page.goto('/homebook-prototype/#/people');
  await page.getByRole('button', { name: /^Owners/ }).click();
  await expect(page.getByTestId('co-owner-panel')).toBeVisible();
  await expect(page.getByTestId('sender-phone-gate')).toHaveCount(0);
  await page.getByLabel('Owner name').fill('Pat Owner');
  await page.getByLabel('Phone number').fill('9175550177');
  await page.getByRole('button', { name: 'Invite Co-Owner' }).click();
  await expect(page.getByTestId('co-owner-share')).toBeVisible();
});

test('metadata-only phone with empty localStorage skips the invite sender gate', async ({ page }) => {
  await stubSignedInOwner(page, metadataPhoneUser);
  await page.goto('/homebook-prototype/#/invite-person');
  await expect(page.getByTestId('invite-person-page')).toBeVisible();
  await expectInviteForm(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('homebook.signupPhone'))).toBe('9175550148');

  await page.goto('/homebook-prototype/#/people?invite=1');
  await expect(page.getByTestId('magic-invite-sheet')).toBeVisible();
  await expect(page.getByTestId('sender-phone-gate')).toHaveCount(0);

  await page.goto('/homebook-prototype/#/people');
  await page.getByRole('button', { name: /^Owners/ }).click();
  await expect(page.getByTestId('co-owner-panel')).toBeVisible();
  await expect(page.getByTestId('sender-phone-gate')).toHaveCount(0);
});
