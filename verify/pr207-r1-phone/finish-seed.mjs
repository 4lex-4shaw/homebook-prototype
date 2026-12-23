import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';

const creds = JSON.parse(readFileSync('/tmp/hb-r1-phone/creds.json', 'utf8'));
const seed = JSON.parse(readFileSync('/tmp/hb-r1-phone/seed.json', 'utf8'));
const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const OUT = '/tmp/hb-r1-phone';

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/seed-shots/${name}.png`, fullPage: true }).catch(() => undefined);
}

async function waitReady(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(800);
}

async function dump(page, label) {
  const text = await page.locator('body').innerText().catch(() => '');
  log(label, page.url(), text.slice(0, 500).replace(/\s+/g, ' '));
}

async function signIn(page, email) {
  await page.goto(BASE);
  await waitReady(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(BASE);
  await waitReady(page);
  const signInBtn = page.getByRole('button', { name: 'Sign in' }).first();
  if (await signInBtn.isVisible().catch(() => false)) await signInBtn.click();
  const usePassword = page.getByRole('button', { name: 'Use a password' });
  if (await usePassword.isVisible().catch(() => false)) await usePassword.click();
  await page.locator('input[type="email"]').fill(email);
  await page.getByTestId('password-input').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2500);
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();
page.setDefaultTimeout(25000);

try {
  log('provider confirm + clock out');
  await signIn(page, creds.provider);
  await dump(page, 'provider home');
  await shot(page, '30-provider-home');
  const openHome = page.getByRole('button', { name: 'Open this home' });
  if (await openHome.count()) {
    await openHome.click();
    await page.waitForTimeout(2000);
  }
  if (page.url().includes('/invite/') || (await page.getByRole('button', { name: 'Open my home' }).count())) {
    const mine = page.getByRole('button', { name: /Open my home|Open this home/ });
    if (await mine.count()) await mine.first().click();
    await page.waitForTimeout(1500);
  }

  await page.goto(`${BASE}#/visits/${seed.visitId}`);
  await waitReady(page);
  await dump(page, 'visit before confirm');
  const confirmLink = page.getByRole('link', { name: 'Confirm this visit' });
  if (await confirmLink.count()) {
    await confirmLink.click();
    await waitReady(page);
    const confirmBtn = page.getByRole('button', { name: 'Confirm', exact: true });
    if (await confirmBtn.count()) {
      await confirmBtn.click();
      await page.waitForTimeout(1500);
    }
    await dump(page, 'confirm page');
    const open = page.getByRole('button', { name: 'Open this home' });
    if (await open.count()) {
      await open.click();
      await page.waitForTimeout(2500);
    }
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    await page.goto(`${BASE}#/visits/${seed.visitId}`);
    await waitReady(page);
    const body = await page.locator('body').innerText();
    if (!/Waiting on confirmation/i.test(body) && (await page.getByTestId('check-in').count() || await page.getByTestId('live-visit').count())) break;
    await page.waitForTimeout(1500);
  }
  await dump(page, 'visit after sync');
  await shot(page, '31-visit-synced');

  const checkIn = page.getByTestId('check-in');
  if (await checkIn.count()) {
    await checkIn.click();
    await page.waitForTimeout(1000);
  }
  const leaveTasks = page.getByTestId('before-you-leave').locator('button.task-row');
  const leaveCount = await leaveTasks.count();
  for (let i = 0; i < leaveCount; i += 1) {
    const task = leaveTasks.nth(i);
    if (!(await task.isDisabled())) await task.click();
  }
  await shot(page, '32-checked-in');
  const checkOut = page.getByTestId('check-out');
  if (await checkOut.count()) {
    if (await checkOut.isDisabled()) {
      const tasks = page.getByTestId('before-you-leave').locator('button.task-row');
      const n = await tasks.count();
      for (let i = 0; i < n; i += 1) {
        if (!(await tasks.nth(i).isDisabled())) await tasks.nth(i).click();
      }
    }
    await checkOut.click();
    await page.waitForTimeout(2000);
  }
  await dump(page, 'after checkout');
  await shot(page, '33-clock-out');

  await page.goto(`${BASE}#/clock-out`);
  await waitReady(page);
  await dump(page, 'clock-out page');
  const draftLink = page.getByRole('link', { name: /Add to draft invoice|Send this invoice/ });
  if (await draftLink.count()) {
    await page.goto(`${BASE}#/invoice-draft`);
    await waitReady(page);
  }
  await dump(page, 'draft');
  await shot(page, '34-draft');

  await page.goto(`${BASE}#/sp/profile`);
  await waitReady(page);
  const venmo = page.getByLabel('Venmo Handle');
  if (await venmo.count()) {
    await venmo.fill('hbr1phoneclean');
    await page.getByRole('button', { name: 'Save Profile Changes' }).click();
    await page.waitForTimeout(1000);
  }

  await page.goto(`${BASE}#/invoice-draft`);
  await waitReady(page);
  const pushNav = page.getByRole('link', { name: /Push Invoice/ });
  if (await pushNav.count()) {
    await pushNav.click();
    await waitReady(page);
  }
  if (await page.getByLabel('Venmo Handle').count()) {
    await page.getByLabel('Venmo Handle').fill('hbr1phoneclean');
    const savePayout = page.getByRole('button', { name: /Save Payout Info/ });
    if (await savePayout.count()) {
      await savePayout.click();
      await waitReady(page);
    }
  }
  await dump(page, 'push page');
  await shot(page, '35-push');
  const pushBtn = page.getByRole('button', { name: /Push Invoice/ });
  if (await pushBtn.count()) {
    await pushBtn.click();
    await page.waitForTimeout(2000);
  }
  await dump(page, 'after push');
  await shot(page, '36-invoice');
  const invoiceMatch = page.url().match(/invoice\/([^/?#]+)/);
  seed.invoiceId = invoiceMatch?.[1] ?? seed.invoiceId;
  if (!seed.invoiceId) {
    await page.goto(`${BASE}#/sp/payments`);
    await waitReady(page);
    await dump(page, 'provider wallet');
    const href = await page.locator('a[href*="#/invoice/"]').first().getAttribute('href').catch(() => null);
    seed.invoiceId = href?.split('/invoice/')[1]?.split(/[/?#]/)[0] ?? null;
  }
  log('invoiceId', seed.invoiceId);

  log('co-owner open home');
  await signIn(page, creds.coowner);
  await page.waitForTimeout(3000);
  await dump(page, 'coowner after sign-in');
  await shot(page, '37-coowner');
  if (!(await page.getByText('77 HB R1 Phone').count())) {
    await page.goto(`${BASE}#/invite/${seed.coownerInviteToken}`);
    await page.waitForTimeout(5000);
    await dump(page, 'coowner invite retry');
  }
  await page.goto(`${BASE}#/people?tab=coowners`);
  await waitReady(page);
  await dump(page, 'coowner people');
  await shot(page, '38-coowner-people');

  log('owner unused invites + invoice check');
  await signIn(page, creds.owner);
  await page.waitForTimeout(2000);
  await dump(page, 'owner home');
  await page.goto(`${BASE}#/wallet`);
  await waitReady(page);
  await dump(page, 'owner wallet');
  await shot(page, '39-owner-wallet');
  if (!seed.invoiceId) {
    const href = await page.locator('a[href*="#/invoice/"]').first().getAttribute('href').catch(() => null);
    seed.invoiceId = href?.split('/invoice/')[1]?.split(/[/?#]/)[0] ?? null;
  }

  await page.goto(`${BASE}#/providers/new`);
  await waitReady(page);
  await page.getByLabel('Name').fill('HB R1 Phone Unused Helper');
  await page.locator('select').first().selectOption('cleaner');
  await page.getByPlaceholder('(646) 555-0193').fill('hb.r1.phone.unused.helper@example.com');
  await page.getByLabel('Rate').fill('40');
  await page.getByRole('button', { name: 'Save & Show Invite QR' }).click();
  await page.waitForTimeout(2500);
  const qrText = await page.locator('body').innerText();
  seed.unusedHelperInviteToken = qrText.match(/CODE:\s*([A-Za-z0-9_-]+)/)?.[1] ?? seed.providerInviteToken;
  log('unused helper invite', seed.unusedHelperInviteToken);

  await page.goto(`${BASE}#/people?tab=coowners`);
  await waitReady(page);
  await dump(page, 'owner coowners');
  await shot(page, '40-owner-coowners');
  await page.getByLabel('Co-owner name').fill('HB R1 Phone Unused Co');
  await page.getByTestId('invite-channel-email').click();
  await page.getByRole('textbox', { name: 'Email' }).fill('hb.r1.phone.unused.co@example.com');
  await page.getByRole('button', { name: 'Invite co-owner' }).click();
  await page.waitForTimeout(2500);
  const inviteUrlText = await page.getByTestId('invite-url-text').innerText().catch(() => '');
  seed.unusedCoownerInviteToken = inviteUrlText.match(/invite\/([A-Za-z0-9_-]+)/)?.[1] ?? seed.coownerInviteToken;
  log('unused coowner invite', seed.unusedCoownerInviteToken);

  writeFileSync(`${OUT}/seed.json`, JSON.stringify(seed, null, 2));
  log('FINISH OK', seed);
} catch (error) {
  await shot(page, 'FINISH-FAIL');
  await dump(page, 'FINISH-FAIL');
  writeFileSync(`${OUT}/seed.json`, JSON.stringify({ ...seed, finishError: String(error) }, null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
