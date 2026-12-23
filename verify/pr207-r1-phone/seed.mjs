import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const creds = JSON.parse(readFileSync('/tmp/hb-r1-phone/creds.json', 'utf8'));
const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const OUT = '/tmp/hb-r1-phone';
mkdirSync(`${OUT}/seed-shots`, { recursive: true });

const seed = {
  homeName: creds.homeName,
  homeAddress: creds.homeAddress,
  providerName: creds.providerName,
  coownerName: creds.coownerName,
};

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/seed-shots/${name}.png`, fullPage: true }).catch(() => undefined);
}

async function waitReady(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(600);
}

async function signIn(page, email) {
  await page.goto(BASE);
  await waitReady(page);
  const signIn = page.getByRole('button', { name: 'Sign in' }).first();
  if (await signIn.isVisible().catch(() => false)) {
    await signIn.click();
  } else {
    await page.getByRole('button', { name: 'Create new account' }).click();
    await page.getByRole('button', { name: /Continue as/ }).click();
  }
  const usePassword = page.getByRole('button', { name: 'Use a password' });
  if (await usePassword.isVisible().catch(() => false)) await usePassword.click();
  await page.locator('input[type="email"]').fill(email);
  await page.getByTestId('password-input').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(1500);
}

async function signOut(page) {
  await page.goto(`${BASE}#/settings`);
  await waitReady(page);
  const btn = page.getByRole('button', { name: /Sign out/i });
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForTimeout(800);
    return;
  }
  await page.goto(BASE);
  await waitReady(page);
  const homeSignOut = page.getByRole('button', { name: /Sign out/i });
  if (await homeSignOut.count()) await homeSignOut.first().click();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
}

async function dump(page, label) {
  const text = await page.locator('body').innerText().catch(() => '');
  log(label, page.url(), text.slice(0, 400).replace(/\s+/g, ' '));
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();
page.setDefaultTimeout(20000);

try {
  log('owner sign-in');
  await signIn(page, creds.owner);
  await dump(page, 'after owner sign-in');
  await shot(page, '01-owner-signin');

  const address = page.getByTestId('home-address');
  if (await address.isVisible().catch(() => false)) {
    await address.fill(creds.homeAddress);
    await page.getByRole('button', { name: /Open Today/ }).click();
    await page.waitForTimeout(2500);
  } else if (await page.getByRole('button', { name: /77 HB R1 Phone/ }).count()) {
    await page.getByRole('button', { name: /77 HB R1 Phone/ }).first().click();
    await page.waitForTimeout(2000);
  }
  await dump(page, 'after home create');
  await shot(page, '02-owner-today');
  if (!(await page.getByText(creds.homeName).count()) && !(await page.getByRole('heading').count())) {
    throw new Error('Home did not open');
  }

  log('create note');
  await page.goto(`${BASE}#/knowledge/new`);
  await waitReady(page);
  await page.getByLabel('Title').fill('R1 phone sweep note');
  await page.getByRole('textbox', { name: 'Note', exact: true }).fill('Door code stays in the vault. This note exists so /knowledge/:id can be measured.');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1500);
  await dump(page, 'after note save');
  await shot(page, '03-note');
  const noteMatch = page.url().match(/knowledge\/([^/?#]+)/);
  seed.noteId = noteMatch?.[1] && noteMatch[1] !== 'new' ? noteMatch[1] : null;
  if (!seed.noteId) {
    await page.goto(`${BASE}#/house`);
    await waitReady(page);
    const noteLink = page.locator('a[href*="#/knowledge/"]').first();
    if (await noteLink.count()) {
      const href = await noteLink.getAttribute('href');
      seed.noteId = href?.split('/knowledge/')[1]?.split(/[?#]/)[0] ?? null;
    }
  }
  log('noteId', seed.noteId);

  log('add provider');
  await page.goto(`${BASE}#/providers/new`);
  await waitReady(page);
  await page.getByLabel('Name').fill(creds.providerName);
  await page.locator('select').first().selectOption('cleaner');
  await page.getByPlaceholder('(646) 555-0193').fill(creds.provider);
  await page.getByLabel('Rate').fill('45');
  await page.getByRole('button', { name: 'Save & Show Invite QR' }).click();
  await page.waitForTimeout(2500);
  await dump(page, 'after provider save');
  await shot(page, '04-invite-qr');
  const qrText = await page.locator('body').innerText();
  const codeMatch = qrText.match(/CODE:\s*([A-Za-z0-9_-]+)/);
  seed.providerInviteToken = codeMatch?.[1] ?? null;
  const spMatch = page.url().match(/sp=([^&]+)/);
  seed.spId = spMatch ? decodeURIComponent(spMatch[1]) : null;
  if (!seed.spId) {
    await page.goto(`${BASE}#/people`);
    await waitReady(page);
    const href = await page.locator(`a[href*="#/providers/"]`).first().getAttribute('href').catch(() => null);
    seed.spId = href?.split('/providers/')[1]?.split(/[/?#]/)[0] ?? null;
  }
  log('spId', seed.spId, 'providerInvite', seed.providerInviteToken);

  log('invite co-owner');
  await page.goto(`${BASE}#/people?tab=coowners`);
  await waitReady(page);
  await page.getByLabel('Co-owner name').fill(creds.coownerName);
  await page.getByTestId('invite-channel-email').click();
  await page.getByRole('textbox', { name: 'Email' }).fill(creds.coowner);
  await page.getByRole('button', { name: 'Invite co-owner' }).click();
  await page.waitForTimeout(2500);
  await dump(page, 'after co-owner invite');
  await shot(page, '05-coowner-invite');
  const inviteUrlText = await page.getByTestId('invite-url-text').innerText().catch(() => '');
  const tokenMatch = inviteUrlText.match(/invite\/([A-Za-z0-9_-]+)/);
  seed.coownerInviteToken = tokenMatch?.[1] ?? null;
  log('coownerInvite', seed.coownerInviteToken);

  log('book visit');
  if (!seed.spId) throw new Error('Missing provider id');
  await page.goto(`${BASE}#/book/${seed.spId}`);
  await waitReady(page);
  await shot(page, '06-book');
  const openSlot = page.locator('button.slot:not([disabled])').filter({ hasText: 'Open' }).first();
  if (!(await openSlot.count())) {
    const anySlot = page.locator('button.slot:not([disabled])').first();
    if (await anySlot.count()) await anySlot.click();
    else throw new Error('No bookable slot');
  } else {
    await openSlot.click();
  }
  await page.getByRole('button', { name: 'Ask them to confirm' }).click();
  await page.waitForTimeout(1500);
  await dump(page, 'after book');
  await shot(page, '07-booked');
  const visitLink = page.getByRole('link', { name: 'Open the visit' });
  if (await visitLink.count()) {
    await visitLink.click();
    await waitReady(page);
  }
  const visitMatch = page.url().match(/visits\/([^/?#]+)/);
  seed.visitId = visitMatch?.[1] ?? null;
  log('visitId', seed.visitId);

  await page.goto(`${BASE}#/messages`);
  await waitReady(page);
  const threadHref = await page.locator('a[href*="#/messages/"]').first().getAttribute('href').catch(() => null);
  seed.threadId = threadHref?.split('/messages/')[1]?.split(/[?#]/)[0] ?? (seed.spId ? `thread-${seed.spId}` : null);
  log('threadId', seed.threadId);

  log('owner send inbox message');
  if (seed.threadId) {
    await page.goto(`${BASE}#/messages/${seed.threadId}`);
    await waitReady(page);
    const composer = page.getByTestId('inbox-composer').locator('textarea, input').first();
    if (await composer.count()) {
      await composer.fill('Please use the side door for this visit.');
      await page.getByRole('button', { name: 'Send' }).click();
      await page.waitForTimeout(800);
    }
  }

  await signOut(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  log('provider signup path');
  await page.goto(BASE);
  await waitReady(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(BASE);
  await waitReady(page);
  await signIn(page, creds.provider);
  await dump(page, 'after provider sign-in');
  await shot(page, '08-provider-signin');
  const finish = page.getByRole('button', { name: /Finish & Open Today/ });
  if (await finish.isVisible().catch(() => false)) {
    await page.getByLabel('Default Rate').fill('$45');
    const venmo = page.locator('label.pay-row input').first();
    if (await venmo.count()) await venmo.fill('hbr1phoneclean');
    await finish.click();
    await page.waitForTimeout(1000);
  }
  await dump(page, 'after provider profile');
  await shot(page, '09-provider-wait');

  if (!seed.providerInviteToken) throw new Error('Missing provider invite token');
  await page.goto(`${BASE}#/invite/${seed.providerInviteToken}`);
  await waitReady(page);
  await shot(page, '10-provider-invite');
  const openPacket = page.getByTestId('invite-open-packet');
  if (await openPacket.count()) {
    await openPacket.click();
    await page.waitForTimeout(2500);
  }
  await dump(page, 'after provider accept');
  await shot(page, '11-provider-home');

  if (seed.visitId) {
    await page.goto(`${BASE}#/visits/${seed.visitId}`);
    await waitReady(page);
    await shot(page, '12-provider-visit');
    const confirm = page.getByRole('link', { name: 'Confirm this visit' });
    if (await confirm.count()) {
      await confirm.click();
      await waitReady(page);
      const yes = page.getByRole('button', { name: 'Confirm' });
      if (await yes.count()) {
        await yes.click();
        await page.waitForTimeout(1500);
      }
      await dump(page, 'after confirm visit');
    }
    await page.goto(`${BASE}#/visits/${seed.visitId}`);
    await waitReady(page);
    const checkIn = page.getByTestId('check-in');
    if (await checkIn.count()) {
      await checkIn.click();
      await page.waitForTimeout(800);
    }
    const leaveTasks = page.getByTestId('before-you-leave').locator('button.task-row');
    const leaveCount = await leaveTasks.count();
    for (let i = 0; i < leaveCount; i += 1) {
      const task = leaveTasks.nth(i);
      if (!(await task.isDisabled())) await task.click();
    }
    await shot(page, '13-checked-in');
    const checkOut = page.getByTestId('check-out');
    if (await checkOut.count()) {
      await checkOut.click();
      await page.waitForTimeout(1500);
    }
    await dump(page, 'after checkout');
    await shot(page, '14-clock-out');
  }

  await page.goto(`${BASE}#/invoice-draft`);
  await waitReady(page);
  await shot(page, '15-draft');
  const pushLink = page.getByRole('link', { name: /Push Invoice/ });
  if (await pushLink.count()) {
    await pushLink.click();
    await waitReady(page);
  } else {
    await page.goto(`${BASE}#/payout-gate`);
    await waitReady(page);
  }
  if (page.url().includes('payout-gate') || (await page.getByLabel('Venmo Handle').count())) {
    const venmoField = page.getByLabel('Venmo Handle');
    if (await venmoField.count()) await venmoField.fill('hbr1phoneclean');
    const savePayout = page.getByRole('button', { name: /Save Payout Info/ });
    if (await savePayout.count()) {
      await savePayout.click();
      await waitReady(page);
    }
  }
  await shot(page, '16-push');
  const pushBtn = page.getByRole('button', { name: /Push Invoice/ });
  if (await pushBtn.count()) {
    await pushBtn.click();
    await page.waitForTimeout(1500);
  }
  await dump(page, 'after push invoice');
  await shot(page, '17-invoice');
  const invoiceMatch = page.url().match(/invoice\/([^/?#]+)/);
  seed.invoiceId = invoiceMatch?.[1] ?? null;
  if (!seed.invoiceId) {
    await page.goto(`${BASE}#/wallet`);
    await waitReady(page);
    const invHref = await page.locator('a[href*="#/invoice/"]').first().getAttribute('href').catch(() => null);
    seed.invoiceId = invHref?.split('/invoice/')[1]?.split(/[/?#]/)[0] ?? null;
  }
  log('invoiceId', seed.invoiceId);

  await signOut(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  log('co-owner join');
  await page.goto(BASE);
  await waitReady(page);
  await signIn(page, creds.coowner);
  await dump(page, 'after coowner sign-in');
  await shot(page, '18-coowner-signin');
  if (!seed.coownerInviteToken) throw new Error('Missing co-owner invite token');
  await page.goto(`${BASE}#/invite/${seed.coownerInviteToken}`);
  await waitReady(page);
  await page.waitForTimeout(2500);
  await dump(page, 'after coowner invite open');
  await shot(page, '19-coowner-join');
  const retry = page.getByTestId('invite-retry-co-owner');
  if (await retry.count()) {
    await retry.click();
    await page.waitForTimeout(2000);
  }
  const coOpen = page.getByTestId('invite-open-packet');
  if (await coOpen.count()) {
    await coOpen.click();
    await page.waitForTimeout(2000);
  }
  await dump(page, 'after coowner join');
  await shot(page, '20-coowner-home');

  writeFileSync(`${OUT}/seed.json`, JSON.stringify(seed, null, 2));
  log('SEED OK', seed);
} catch (error) {
  await shot(page, 'FAIL');
  await dump(page, 'FAIL');
  writeFileSync(`${OUT}/seed.json`, JSON.stringify({ ...seed, error: String(error) }, null, 2));
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
