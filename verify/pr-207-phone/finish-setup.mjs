#!/usr/bin/env node
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';

const STATE = '/tmp/hb-phone-state/accounts.json';
const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const accounts = JSON.parse(readFileSync(STATE, 'utf8'));

async function signInUi(page, email) {
  await page.goto(`${BASE}#/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const signIn = page.getByRole('button', { name: 'Sign in' });
  if (await signIn.count()) await signIn.click();
  await page.waitForTimeout(400);
  const usePassword = page.getByRole('button', { name: 'Use a password' });
  if (await usePassword.count()) await usePassword.click();
  await page.waitForTimeout(400);
  await page.locator('input[type="email"], input[autocomplete="username"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(accounts.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2500);
}

async function main() {
  const browser = await chromium.launch();

  const ownerCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: '/tmp/hb-phone-state/owner.json' });
  const owner = await ownerCtx.newPage();
  await owner.goto(`${BASE}#/invite-qr?sp=sp-hbphoneclean-my0d3zfj`, { waitUntil: 'domcontentloaded' });
  await owner.waitForTimeout(3000);
  const qrText = await owner.locator('body').innerText();
  console.log('QR PAGE\n', qrText.slice(0, 800));
  await owner.screenshot({ path: 'verify/pr-207-phone/screenshots/setup-invite-qr-real.png', fullPage: true });
  const tokenMatch = qrText.match(/#\/invite\/([A-Za-z0-9]+)/) || qrText.match(/invite\/([A-Za-z0-9]{16,})/);
  let helperToken = tokenMatch ? tokenMatch[1] : null;
  if (!helperToken) {
    const html = await owner.content();
    const htmlMatch = html.match(/#\/invite\/([A-Za-z0-9]+)/);
    helperToken = htmlMatch ? htmlMatch[1] : null;
  }
  console.log('helperToken', helperToken);

  await owner.goto(`${BASE}#/people?tab=coowners`, { waitUntil: 'domcontentloaded' });
  await owner.waitForTimeout(1500);
  const coText = await owner.locator('body').innerText();
  console.log('CO PAGE\n', coText.slice(0, 800));
  await ownerCtx.storageState({ path: '/tmp/hb-phone-state/owner.json' });

  const helperInviteUrl = helperToken ? `${BASE}#/invite/${helperToken}` : accounts.helperInviteUrl;
  const coInviteUrl = `${BASE}#/invite/ad714ec7d87a48373795b474cc54a0905896`;

  const spCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const sp = await spCtx.newPage();
  await signInUi(sp, accounts.sp.email);
  await sp.goto(helperInviteUrl, { waitUntil: 'domcontentloaded' });
  await sp.waitForTimeout(1500);
  console.log('SP INVITE\n', (await sp.locator('body').innerText()).slice(0, 500));
  const accept = sp.getByTestId('invite-open-packet');
  if (await accept.count()) {
    await accept.click();
    await sp.waitForTimeout(3000);
  }
  const openHome = sp.getByTestId('open-my-home');
  if (await openHome.count()) {
    await openHome.click();
    await sp.waitForTimeout(2000);
  }
  console.log('SP AFTER\n', sp.url(), (await sp.locator('body').innerText()).slice(0, 400));
  await sp.screenshot({ path: 'verify/pr-207-phone/screenshots/setup-provider.png', fullPage: true });
  await spCtx.storageState({ path: '/tmp/hb-phone-state/provider.json' });

  const coCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const co = await coCtx.newPage();
  await signInUi(co, accounts.co.email);
  await co.goto(coInviteUrl, { waitUntil: 'domcontentloaded' });
  await co.waitForTimeout(2000);
  console.log('CO INVITE\n', (await co.locator('body').innerText()).slice(0, 500));
  const coAccept = co.getByRole('button', { name: /Accept|Join|Open/ }).first();
  if (await coAccept.count()) {
    await coAccept.click();
    await co.waitForTimeout(3000);
  }
  console.log('CO AFTER\n', co.url(), (await co.locator('body').innerText()).slice(0, 400));
  await co.screenshot({ path: 'verify/pr-207-phone/screenshots/setup-coowner.png', fullPage: true });
  await coCtx.storageState({ path: '/tmp/hb-phone-state/coowner.json' });

  accounts.helperInviteUrl = helperInviteUrl;
  accounts.coInviteUrl = coInviteUrl;
  accounts.helperToken = helperToken;
  writeFileSync(STATE, JSON.stringify(accounts, null, 2));
  writeFileSync('verify/pr-207-phone/setup-summary.json', JSON.stringify({
    homeName: accounts.homeName,
    ownerEmail: accounts.owner.email,
    coEmail: accounts.co.email,
    spEmail: accounts.sp.email,
    helperInviteUrl,
    coInviteUrl,
    helperToken,
    providerUrl: sp.url(),
    coownerUrl: co.url(),
  }, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
