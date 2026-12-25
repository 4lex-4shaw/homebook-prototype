import { expect, test } from '@playwright/test';

test('email invite leads with the sign-in link and keeps the code optional', async ({ page }) => {
  await page.goto('/homebook-prototype/#/invite/demo-helper-maria');
  await expect(page.getByTestId('helper-invite')).toBeVisible();
  await expect(page.getByText('Accept & Open Homebook')).toBeVisible();
  await expect(page.getByText('Check your email and tap the sign-in link.')).toHaveCount(0);
  await expect(page.getByTestId('invite-open-packet')).toBeDisabled();
  await page.getByTestId('invite-phone-input').fill('9175550148');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
});

test('SMS invite opens the packet without a phone code', async ({ page }) => {
  await page.goto('/homebook-prototype/#/invite/demo-helper-sms');
  const invite = page.getByTestId('helper-invite');
  await expect(invite).toBeVisible();
  await expect(invite).not.toContainText('If this invite is live');
  await expect(page.getByTestId('invite-open-packet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send code' })).toHaveCount(0);
  await expect(page.getByTestId('invite-open-packet')).toBeDisabled();
  await page.getByTestId('invite-email-input').fill('jordan@example.com');
  await page.getByTestId('invite-open-packet').click();
  await expect(page.getByTestId('helper-packet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Jordan Hale' })).toBeVisible();
});
