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
  await page.waitForTimeout(900);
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
  await page.waitForTimeout(3000);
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
  await signIn(page, creds.provider);
  await dump(page, 'provider');
  await page.goto(`${BASE}#/visits/${seed.visitId}`);
  await waitReady(page);
  await page.waitForTimeout(2500);
  await dump(page, 'visit');
  await shot(page, '50-visit');

  const checkIn = page.getByTestId('check-in');
  if (await checkIn.count()) {
    await checkIn.click();
    await page.waitForTimeout(1200);
  } else {
    throw new Error('Check in not available');
  }
  const leaveTasks = page.getByTestId('before-you-leave').locator('button.task-row');
  const leaveCount = await leaveTasks.count();
  for (let i = 0; i < leaveCount; i += 1) {
    const task = leaveTasks.nth(i);
    if (!(await task.isDisabled())) await task.click();
  }
  await shot(page, '51-checked-in');
  const checkOut = page.getByTestId('check-out');
  if (await checkOut.isDisabled()) throw new Error('Check out still disabled');
  await checkOut.click();
  await page.waitForTimeout(2000);
  await dump(page, 'clock-out');
  await shot(page, '52-clock-out');

  await page.goto(`${BASE}#/sp/profile`);
  await waitReady(page);
  if (await page.getByLabel('Venmo Handle').count()) {
    await page.getByLabel('Venmo Handle').fill('hbr1phoneclean');
    await page.getByRole('button', { name: 'Save Profile Changes' }).click();
    await page.waitForTimeout(800);
  }

  await page.goto(`${BASE}#/invoice-draft`);
  await waitReady(page);
  await dump(page, 'draft');
  await shot(page, '53-draft');
  const pushNav = page.getByRole('link', { name: /Push Invoice/ });
  if (await pushNav.count()) {
    await pushNav.click();
    await waitReady(page);
  }
  if (await page.getByLabel('Venmo Handle').count()) {
    await page.getByLabel('Venmo Handle').fill('hbr1phoneclean');
    const save = page.getByRole('button', { name: /Save Payout Info/ });
    if (await save.count()) {
      await save.click();
      await waitReady(page);
    }
  }
  await dump(page, 'push');
  const pushBtn = page.getByRole('button', { name: /Push Invoice/ });
  if (!(await pushBtn.count())) throw new Error('Push invoice button missing');
  await pushBtn.click();
  await page.waitForTimeout(2500);
  await dump(page, 'after push');
  await shot(page, '54-pushed');
  seed.invoiceId = page.url().match(/invoice\/([^/?#]+)/)?.[1] ?? seed.invoiceId;

  await signIn(page, creds.owner);
  await page.waitForTimeout(2500);
  await page.goto(`${BASE}#/wallet`);
  await waitReady(page);
  await dump(page, 'owner wallet');
  await shot(page, '55-wallet');
  if (!seed.invoiceId) {
    const href = await page.locator('a[href*="#/invoice/"]').first().getAttribute('href').catch(() => null);
    seed.invoiceId = href?.split('/invoice/')[1]?.split(/[/?#]/)[0] ?? null;
  }
  if (seed.invoiceId) {
    await page.goto(`${BASE}#/invoice/${seed.invoiceId}`);
    await waitReady(page);
    await dump(page, 'invoice detail');
    await shot(page, '56-invoice-detail');
  }

  await page.goto(`${BASE}#/invite-qr?sp=sp-hbr1phoneunu-my0i4w81`);
  await waitReady(page);
  await page.waitForTimeout(1500);
  const qrText = await page.locator('body').innerText();
  seed.unusedHelperInviteToken = qrText.match(/CODE:\s*([A-Za-z0-9_-]+)/)?.[1] ?? null;
  seed.unusedHelperSpId = 'sp-hbr1phoneunu-my0i4w81';
  log('unused helper', seed.unusedHelperInviteToken);

  await page.goto(`${BASE}#/people?tab=coowners`);
  await waitReady(page);
  await page.waitForTimeout(1000);
  await page.getByLabel('Co-owner name').fill('HB R1 Phone Unused Co');
  await page.getByTestId('invite-channel-email').click();
  await page.getByRole('textbox', { name: 'Email' }).fill('hb.r1.phone.unused.co@example.com');
  await page.getByRole('button', { name: 'Invite co-owner' }).click();
  await page.waitForTimeout(2500);
  const inviteUrlText = await page.getByTestId('invite-url-text').innerText().catch(() => '');
  seed.unusedCoownerInviteToken = inviteUrlText.match(/invite\/([A-Za-z0-9_-]+)/)?.[1] ?? null;
  log('unused coowner', seed.unusedCoownerInviteToken);

  writeFileSync(`${OUT}/seed.json`, JSON.stringify(seed, null, 2));
  log('INVOICE SEED OK', seed);
} catch (error) {
  await shot(page, 'INVOICE-FAIL');
  await dump(page, 'INVOICE-FAIL');
  writeFileSync(`${OUT}/seed.json`, JSON.stringify({ ...seed, invoiceError: String(error) }, null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
