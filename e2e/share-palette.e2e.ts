import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const shotDir = 'docs/screens/fix-share-palette';

async function openDemo(page: import('@playwright/test').Page) {
  await page.goto('/homebook-prototype/?demo=1');
  await expect(page.getByRole('heading', { name: /Alex/ })).toBeVisible();
}

async function fillInvite(page: import('@playwright/test').Page, channel: 'email' | 'whatsapp', contact: string) {
  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Name').fill('Riley Chen');
  await sheet.getByTestId(channel === 'email' ? 'invite-channel-email' : 'invite-channel-whatsapp').click();
  await sheet.getByRole('textbox', { name: channel === 'email' ? 'Email Address' : 'Phone number' }).fill(contact);
  if (channel === 'email') await sheet.getByTestId('invite-provider-phone').fill('9175550199');
  await sheet.getByLabel('Hourly Rate').fill('40');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
}

test('OS dark mode still renders the paper and teal palette', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDemo(page);
  const colors = await page.evaluate(() => {
    const body = getComputedStyle(document.body).backgroundColor;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    return {
      body,
      accent,
      scheme: getComputedStyle(document.documentElement).colorScheme,
    };
  });
  expect(colors.body).toBe('rgb(247, 246, 241)');
  expect(colors.accent).toBe('#165B33');
  expect(colors.scheme).toContain('light');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: `${shotDir}/iphone-dark-os-today.png` });
  }
  await page.goto('/homebook-prototype/#/people');
  const invite = page.getByRole('button', { name: '+ Invite' });
  await expect(invite).toBeVisible();
  await expect(invite).toHaveCSS('background-color', 'rgb(22, 91, 51)');
});

test('invite modal Email and WhatsApp toggle validates the matching contact', async ({ page }) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await expect(sheet.getByTestId('invite-channel-email')).toBeVisible();
  await expect(sheet.getByTestId('invite-channel-whatsapp')).toBeVisible();
  await expect(sheet.getByTestId('invite-channel-whatsapp')).toHaveAttribute('aria-checked', 'true');
  await expect(sheet.getByRole('textbox', { name: 'Phone number' })).toBeVisible();
  const channelOrder = await sheet.getByTestId('invite-contact-field').locator('[role="radio"]').allTextContents();
  expect(channelOrder).toEqual(['WhatsApp', 'QR Code', 'Email']);
  await sheet.getByLabel('Name').fill('Riley Chen');
  await sheet.getByRole('textbox', { name: 'Phone number' }).fill('riley@example.com');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(sheet.getByText('Enter a phone number, not an email.')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Phone number' }).fill('555-0100');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(sheet.getByText('That phone number looks short. Use 10 to 15 digits.')).toBeVisible();
  await sheet.getByTestId('invite-channel-email').click();
  await expect(sheet.getByRole('textbox', { name: 'Email Address' })).toBeVisible();
  await expect(sheet.getByTestId('invite-provider-phone')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Email Address' }).fill('9175550199');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(sheet.getByText('Enter an email address, not a phone number.')).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Email Address' }).fill('riley@example.com');
  await sheet.getByLabel('Hourly Rate').fill('40');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(sheet.getByTestId('invite-email-ready')).toBeVisible();
});

test('email invite path offers mail and copy fallback', async ({ page }, testInfo) => {
  await openDemo(page);
  await fillInvite(page, 'email', 'riley@example.com');
  await expect(page.getByTestId('invite-email-ready')).toBeVisible();
  await expect(page.getByTestId('invite-share-notice')).toContainText(/Mail opened|Mail did not open|invite was not sent/i);
  await expect(page.getByTestId('invite-share-notice')).not.toContainText('Email sent');
  await expect(page.getByTestId('share-email')).toHaveText('Open in Mail');
  await expect(page.getByTestId('share-copy')).toHaveText('Copy link');
  const url = page.getByTestId('invite-url-text');
  await expect(url).toBeVisible();
  const fit = await url.evaluate((node) => {
    const modal = node.closest('.modal');
    return {
      text: node.scrollWidth <= node.clientWidth,
      modal: modal ? modal.scrollWidth <= modal.clientWidth : false,
    };
  });
  expect(fit.text).toBe(true);
  expect(fit.modal).toBe(true);
  await page.getByTestId('share-copy').click();
  await expect(page.getByTestId('share-copy')).toHaveText('Copied!');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: `${shotDir}/iphone-invite-email.png` });
  }
});

test('provider QR invite creates a scannable code', async ({ page }) => {
  await openDemo(page);
  await page.goto('/homebook-prototype/#/people?invite=1');
  const sheet = page.getByTestId('magic-invite-sheet');
  await sheet.getByLabel('Name').fill('Riley Chen');
  await sheet.getByTestId('invite-channel-qr').click();
  await sheet.getByTestId('invite-provider-phone').fill('9175550199');
  await sheet.getByLabel('Hourly Rate').fill('40');
  await sheet.getByRole('button', { name: 'Send invite' }).click();
  await expect(page.getByTestId('invite-qr-ready')).toBeVisible();
  await expect(page.getByTestId('invite-qr-image')).toBeVisible();
  const inviteUrl = await page.getByTestId('invite-url-text').innerText();
  await page.goto(inviteUrl);
  await expect(page.getByTestId('helper-invite')).toBeVisible();
  await expect(page.getByText('This invite has ended')).toHaveCount(0);
});

test('WhatsApp invite path offers WhatsApp, Messages, and copy fallback', async ({ page }, testInfo) => {
  await openDemo(page);
  await fillInvite(page, 'whatsapp', '9175550199');
  await expect(page.getByTestId('invite-whatsapp-ready')).toBeVisible();
  await expect(page.getByTestId('invite-share-notice')).toContainText(/WhatsApp opened|WhatsApp did not open/);
  await expect(page.getByTestId('invite-share-notice')).not.toContainText('Invite sent');
  const whatsapp = page.getByTestId('share-whatsapp');
  await expect(whatsapp).toBeVisible();
  await expect(whatsapp).toHaveText('WhatsApp');
  await expect(page.getByTestId('share-sms')).toHaveText('Messages');
  await expect(page.getByTestId('share-copy')).toHaveText('Copy link');
  const href = await whatsapp.getAttribute('href');
  expect(href).toMatch(/^https:\/\/wa\.me\/19175550199\?text=/);
  const smsHref = await page.getByTestId('share-sms').getAttribute('href');
  expect(smsHref).toMatch(/^sms:9175550199[?&]body=/);
  expect(smsHref).not.toContain('?&body=');
  await page.getByTestId('share-copy').click();
  await expect(page.getByTestId('share-copy')).toHaveText('Copied!');
  if (testInfo.project.name.includes('iphone')) {
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: `${shotDir}/iphone-invite-whatsapp.png` });
  }
});
