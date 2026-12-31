import { expect, test, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const phoneUser = {
  id: 'phone-owner-1',
  email: 'phone.owner@example.com',
  email_confirmed_at: '2026-12-01T00:00:00Z',
  phone: '+19175550100',
  phone_confirmed_at: '2026-12-01T00:00:00Z',
  identities: [{ provider: 'email' }, { provider: 'phone' }],
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

async function mockPhoneEntry(page: Page, options: { paired?: boolean; stored?: boolean; channel?: string }) {
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    const method = route.request().method();
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
    };
    if (method === 'OPTIONS' && (url.includes('/auth/v1/') || url.includes('/rpc/'))) {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    if (url.includes('/rpc/remember_otp_channel')) {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(null) });
      return;
    }
    if (url.includes('/rpc/phone_entry_status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify({ paired: Boolean(options.paired), stored: Boolean(options.stored) }),
      });
      return;
    }
    if (url.includes('/auth/v1/otp')) {
      const raw = route.request().postData() ?? '';
      const body = raw ? JSON.parse(raw) as { phone?: string; channel?: string; create_user?: boolean } : {};
      if (body.phone && !options.paired) {
        await route.fulfill({
          status: 422,
          contentType: 'application/json',
          headers: cors,
          body: JSON.stringify({ error_code: 'otp_disabled', code: 'otp_disabled', msg: 'Signups not allowed for otp' }),
        });
        return;
      }
      if (options.channel) expect(body.channel ?? 'sms').toBe(options.channel);
      await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({}) });
      return;
    }
    if (url.includes('/auth/v1/verify')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify({
          access_token: 'phone-access',
          refresh_token: 'phone-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: phoneUser,
        }),
      });
      return;
    }
    if (url.includes('/rpc/my_homes')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: cors,
        body: JSON.stringify([{
          id: 'home-fulton',
          name: '130 Fulton St',
          address: '130 Fulton St',
          phone: '',
          role: 'customer',
          is_owner: true,
          recovery_key: 'ownerrecoverykey000001',
        }]),
      });
      return;
    }
    if (url.includes('/rpc/my_owner_setup_pending')) {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(false) });
      return;
    }
    await route.continue();
  });
}

test('paired phone signs in with SMS', async ({ page }) => {
  await mockPhoneEntry(page, { paired: true, channel: 'sms' });
  await page.goto('/homebook-prototype/?signin=1');
  await page.getByTestId('phone-sign-in-number').fill('9175550100');
  await page.getByTestId('phone-send-sms').click();
  await expect(page.getByTestId('phone-code-sent')).toContainText('(917) 555-0100');
  await page.getByTestId('phone-otp-code').fill('123456');
  await page.getByTestId('phone-verify-code').click();
  await expect(page.getByTestId('phone-sign-in-error')).toHaveCount(0);
});

test('paired phone signs in with WhatsApp', async ({ page }) => {
  await mockPhoneEntry(page, { paired: true, channel: 'whatsapp' });
  await page.goto('/homebook-prototype/?signin=1');
  await page.getByTestId('phone-sign-in-number').fill('9175550100');
  await page.getByTestId('phone-send-whatsapp').click();
  await expect(page.getByTestId('phone-code-sent')).toContainText('Enter the code we sent to');
  await page.getByTestId('phone-otp-code').fill('123456');
  await page.getByTestId('phone-verify-code').click();
  await expect(page.getByTestId('phone-sign-in-error')).toHaveCount(0);
});

test('unpaired phone opens Create account with the phone prefilled', async ({ page }) => {
  await mockPhoneEntry(page, { paired: false, stored: false });
  await page.goto('/homebook-prototype/?signin=1');
  await page.getByTestId('phone-sign-in-number').fill('9175550199');
  await page.getByTestId('phone-send-whatsapp').click();
  await expect(page.getByRole('heading', { name: 'How will you use Homebook?' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue as Homeowner →' }).click();
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await expect(page.getByTestId('signup-phone')).toHaveValue(/9175550199|\+19175550199/);
  await page.getByTestId('signup-email').fill('new.owner@example.com');
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByTestId('open-email-link')).toBeVisible();
});
