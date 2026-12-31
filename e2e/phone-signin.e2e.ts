import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function mockPhoneAuth(page: import('@playwright/test').Page) {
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
    if (url.includes('/rpc/remember_otp_channel') || url.includes('/rpc/phone_entry_status')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(url.includes('phone_entry_status') ? { paired: true, stored: true } : null),
      });
      return;
    }
    if (url.includes('/auth/v1/otp')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({}),
      });
      return;
    }
    if (url.includes('/auth/v1/verify')) {
      const raw = route.request().postData() ?? '';
      const body = raw ? JSON.parse(raw) as { type?: string; token?: string; phone?: string } : { type: 'sms', token: '123456', phone: '+19175550100' };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          access_token: 'phone-access',
          refresh_token: 'phone-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: {
            id: 'phone-user',
            phone: body.phone ?? '+19175550100',
            aud: 'authenticated',
            role: 'authenticated',
            identities: [{ id: 'phone-user', provider: 'phone' }],
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test('phone sign-in sends a code and accepts a mocked 6-digit OTP', async ({ page }) => {
  await mockPhoneAuth(page);
  await page.goto('/homebook-prototype/?signin=1');
  await expect(page.getByTestId('phone-country-code')).toHaveValue('+1');
  await page.getByTestId('phone-sign-in-number').fill('9175550100');
  await page.getByTestId('phone-send-sms').click();
  await expect(page.getByTestId('phone-code-sent')).toContainText('Enter the code we sent to');
  await expect(page.getByTestId('phone-resend-code')).toBeDisabled();
  await page.getByTestId('phone-otp-code').fill('123456');
  await page.getByTestId('phone-verify-code').click();
  await expect(page.getByTestId('phone-sign-in-error')).toHaveCount(0);
  await expect(page.getByTestId('confirmed-email-gate')).toBeVisible();
  await expect(page.getByTestId('welcome-onboarding')).toHaveCount(0);
});

test('email sign-in stays available beside phone sign-in', async ({ page }) => {
  await page.goto('/homebook-prototype/?signin=1');
  await expect(page.getByTestId('phone-sign-in')).toBeVisible();
  await page.getByTestId('use-email-sign-in').click();
  await expect(page.getByTestId('welcome-email-signin')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use a password' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Forgot password' })).toBeVisible();
});
