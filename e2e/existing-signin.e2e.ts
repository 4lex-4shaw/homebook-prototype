import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const AUTH_KEY = 'sb-ffhmsxgqzmljpyyidfrz-auth-token';

const ownerUser = {
  id: 'owner-1',
  email: 'alex.forshaw@gmail.com',
  email_confirmed_at: '2026-12-01T00:00:00Z',
  identities: [{ provider: 'email' }],
  user_metadata: { full_name: 'Alex Owner' },
  app_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const phoneUser = {
  id: 'phone-owner-1',
  email: 'phone.owner@example.com',
  email_confirmed_at: '2026-12-01T00:00:00Z',
  phone: '19175550100',
  phone_confirmed_at: '2026-12-01T00:00:00Z',
  identities: [{ provider: 'email' }, { provider: 'phone' }],
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const ownerHome = {
  id: 'home-fulton',
  name: '130 Fulton St',
  address: '130 Fulton St',
  phone: '9174992203',
  role: 'customer',
  is_owner: true,
  recovery_key: 'ownerrecoverykey000001',
};

function sessionFor(user: Record<string, unknown>) {
  return {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user,
  };
}

async function stubSignedInOwner(page: Page) {
  await page.addInitScript(({ AUTH_KEY, ownerUser, ownerHome }) => {
    const loggedOut = sessionStorage.getItem('e2e.loggedOut') === '1' && sessionStorage.getItem('e2e.signedIn') !== '1';
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user: ownerUser,
    };
    if (!loggedOut) {
    localStorage.setItem(AUTH_KEY, JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'ownerrecoverykey000001',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '9174992203',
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
      ownerProfile: { name: 'Alex Owner', phone: '9174992203', email: 'alex.forshaw@gmail.com', venmo: '', zelle: '', nickname: '130 Fulton St', entryNote: '' },
    }));
    }
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/logout')) {
        sessionStorage.setItem('e2e.loggedOut', '1');
        sessionStorage.removeItem('e2e.signedIn');
        localStorage.removeItem(AUTH_KEY);
        return json({});
      }
      if (url.includes('/auth/v1/otp')) return json({});
      if (url.includes('/auth/v1/verify')) {
        sessionStorage.setItem('e2e.signedIn', '1');
        localStorage.setItem(AUTH_KEY, JSON.stringify(session));
        localStorage.setItem('homebook.mode', 'home');
        localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
          key: 'ownerrecoverykey000001',
          homeId: 'home-fulton',
          name: '130 Fulton St',
          address: '130 Fulton St',
          phone: '9174992203',
          role: 'customer',
          isOwner: true,
          profileUpdatedAt: '2026-12-24T12:00:00.000Z',
          tombstones: [],
        }));
        return json(session);
      }
      if (url.includes('/auth/v1/user')) return json(ownerUser);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) return json([ownerHome]);
      if (url.includes('/rpc/my_owner_setup_pending')) return json(false);
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull') || url.includes('/rpc/provider_pull')) {
        return json({ home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9174992203', updated_at: '2026-12-24T12:00:00.000Z' }, records: [] });
      }
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rest/v1/') || url.includes('/rpc/')) return json([]);
      return original(input, init);
    };
  }, { AUTH_KEY, ownerUser, ownerHome });
}

async function mockSignedOutAuth(page: Page, options: { phoneError?: boolean; phoneUser?: boolean; emailUser?: Record<string, unknown> }) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    if (method === 'OPTIONS' && url.includes('/auth/v1/')) {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
        },
      });
      return;
    }
    if (url.includes('/auth/v1/otp')) {
      const raw = route.request().postData() ?? '';
      const body = raw ? JSON.parse(raw) as { phone?: string; email?: string; create_user?: boolean; options?: { shouldCreateUser?: boolean } } : {};
      if (body.phone && options.phoneError) {
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify({ error: 'otp_disabled', error_code: 'otp_disabled', error_description: 'Signups not allowed for otp', code: 'otp_disabled', msg: 'Signups not allowed for otp' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({}),
      });
      return;
    }
    if (url.includes('/auth/v1/verify')) {
      const user = options.phoneUser ? phoneUser : (options.emailUser ?? ownerUser);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(sessionFor(user)),
      });
      return;
    }
    if (url.includes('/rpc/remember_otp_channel')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(null),
      });
      return;
    }
    if (url.includes('/rpc/phone_entry_status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ paired: false, stored: Boolean(options.phoneError) }),
      });
      return;
    }
    if (url.includes('/rpc/my_homes')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(options.emailUser && (options.emailUser as { id?: string }).id === 'new-user' ? [] : [ownerHome]),
      });
      return;
    }
    await route.continue();
  });
}

test('existing email owner logs out, signs in by email code, and lands on the home', async ({ page }) => {
  await stubSignedInOwner(page);
  await page.goto('/homebook-prototype/#/profile');
  await page.getByTestId('log-out').click();
  await page.getByTestId('log-out-this-device').click();
  await expect(page.getByRole('heading', { name: /Sign in/ })).toBeVisible();
  await expect(page.getByTestId('phone-sign-in')).toBeVisible();
  await page.getByTestId('use-email-sign-in').click();
  await expect(page.getByTestId('welcome-email-signin')).toBeVisible();
  await expect(page.getByText('How will you use Homebook?')).toHaveCount(0);
  await page.getByTestId('sign-in-email').fill('alex.forshaw@gmail.com');
  await page.getByRole('button', { name: 'Send link' }).click();
  await page.getByTestId('email-otp-code').fill('123456');
  await page.getByTestId('verify-email-code').click();
  await expect(page.getByTestId('own-home')).toBeVisible();
  await expect(page.getByRole('heading', { name: '130 Fulton St' })).toBeVisible();
  await expect(page.getByText('How will you use Homebook?')).toHaveCount(0);
  await expect(page.getByText('Create your account')).toHaveCount(0);
});

test('unpaired stored phone offers email sign-in and a different number', async ({ page }) => {
  await mockSignedOutAuth(page, { phoneError: true });
  await page.goto('/homebook-prototype/?signin=1');
  await page.getByTestId('phone-sign-in-number').fill('9174992203');
  await page.getByTestId('phone-send-sms').click();
  await expect(page.getByTestId('phone-sign-in-error')).toContainText('saved on an existing Homebook account');
  await expect(page.getByTestId('phone-sign-in-error')).toContainText('verify this phone in Account settings');
  await expect(page.getByTestId('phone-sign-in-error')).not.toContainText('someone else');
  await expect(page.getByTestId('phone-fallback-email')).toBeVisible();
  await expect(page.getByTestId('phone-different-number')).toBeVisible();
  await expect(page.getByText('How will you use Homebook?')).toHaveCount(0);
});

test('verified-phone user signs in by phone', async ({ page }) => {
  await mockSignedOutAuth(page, { phoneUser: true });
  await page.goto('/homebook-prototype/?signin=1');
  await page.getByTestId('phone-sign-in-number').fill('9175550100');
  await page.getByTestId('phone-send-sms').click();
  await expect(page.getByTestId('phone-code-sent')).toContainText('Enter the code we sent to');
  await page.getByTestId('phone-otp-code').fill('123456');
  await page.getByTestId('phone-verify-code').click();
  await expect(page.getByTestId('phone-sign-in-error')).toHaveCount(0);
});

test('new user goes through Create account', async ({ page }) => {
  await page.goto('/homebook-prototype/');
  await expect(page.getByRole('heading', { name: /Sign in/ })).toBeVisible();
  await page.getByRole('button', { name: 'New to Homebook? Create an account' }).click();
  await expect(page.getByRole('heading', { name: 'How will you use Homebook?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue as Homeowner →' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.getByTestId('signup-email').fill('new.owner@example.com');
  await page.getByTestId('signup-phone').fill('9175550199');
  await expect(page.getByRole('button', { name: 'Send link' })).toBeEnabled();
});
