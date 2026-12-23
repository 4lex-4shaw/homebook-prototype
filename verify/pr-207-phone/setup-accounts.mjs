#!/usr/bin/env node
/**
 * Create NEW phone-layout test accounts and home "77 HB Phone Test".
 * Does not touch other agents' homes or the owner's real accounts.
 */
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const STATE_DIR = '/tmp/hb-phone-state';
const BASE = process.env.HB_BASE || 'http://127.0.0.1:4173/homebook-prototype/';
const SUPABASE_URL = 'https://ffhmsxgqzmljpyyidfrz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_VDV1Z0dzp61OWG22ZtZNeg_xhTWHFbx';
const HOME_ADDRESS = '77 HB Phone Test, 770 Phone Frame Street, Brooklyn, NY 11201';
const PASSWORD = process.env.HB_PHONE_PASSWORD || `HbPhone-${Date.now()}!x`;

mkdirSync(STATE_DIR, { recursive: true });
mkdirSync(join(ROOT, 'screenshots'), { recursive: true });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const STABLE_MAIL_DOMAINS = new Set(['gmeenramy.com', 'tanpony.com']);

async function newInbox() {
  for (let i = 0; i < 12; i++) {
    const created = await fetch('https://api.internal.temp-mail.io/api/v3/email/new', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ min_name_length: 10, max_name_length: 12 }),
    }).then((r) => r.json());
    if (!created?.email) throw new Error(`temp-mail failed: ${JSON.stringify(created)}`);
    await sleep(1500);
    const domain = created.email.split('@')[1];
    const probe = await fetch(`https://api.internal.temp-mail.io/api/v3/email/${created.email}/messages`).then((r) => r.json());
    if (Array.isArray(probe) && (STABLE_MAIL_DOMAINS.has(domain) || i >= 6)) return created.email;
    console.log('skipping unstable inbox', created.email, probe);
  }
  throw new Error('Could not allocate a stable temp inbox');
}

async function waitForMail(email, predicate, timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const msgs = await fetch(`https://api.internal.temp-mail.io/api/v3/email/${email}/messages`).then((r) => r.json());
    if (Array.isArray(msgs)) {
      const hit = msgs.find(predicate);
      if (hit) return hit;
    } else {
      console.log('mail poll', email, msgs);
    }
    await sleep(4000);
  }
  throw new Error(`No matching email for ${email}`);
}

function extractUrl(message) {
  const text = `${message.body_text || ''}\n${message.body_html || ''}`;
  const match = text.match(/https?:\/\/[^\s"'<>]+/);
  return match ? match[0].replace(/&amp;/g, '&') : null;
}

async function confirmSignup(email) {
  const mail = await waitForMail(email, (m) => /confirm your email/i.test(m.subject || '') || /verify\?token=/i.test(`${m.body_text || ''}${m.body_html || ''}`));
  const url = extractUrl(mail);
  if (!url) throw new Error(`No confirm URL in mail for ${email}`);
  const res = await fetch(url, { redirect: 'manual' });
  if (![200, 303, 302].includes(res.status)) {
    throw new Error(`Confirm failed for ${email}: ${res.status}`);
  }
}

async function signInExisting(email) {
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const signed = await supabase.auth.signInWithPassword({ email, password: PASSWORD });
  if (signed.error) throw new Error(`signIn ${email}: ${signed.error.message}`);
  return { email, userId: signed.data.user.id };
}

async function signUpFresh() {
  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const email = await newInbox();
    try {
      const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await supabase.auth.signUp({
        email,
        password: PASSWORD,
        options: { emailRedirectTo: 'https://4lex-4shaw.github.io/homebook-prototype/' },
      });
      if (error) throw new Error(`signUp ${email}: ${error.message}`);
      if (!data.user) throw new Error(`signUp ${email}: no user`);
      if (!data.session) await confirmSignup(email);
      const signed = await supabase.auth.signInWithPassword({ email, password: PASSWORD });
      if (signed.error) throw new Error(`signIn ${email}: ${signed.error.message}`);
      return { email, userId: signed.data.user.id };
    } catch (err) {
      lastError = err;
      console.log(`signup attempt ${attempt} failed for ${email}: ${err.message}`);
      if (/rate limit/i.test(err.message)) await sleep(70000);
      else await sleep(3000);
    }
  }
  throw lastError;
}

async function signInUi(page, email) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sign in' }).click();
  const passwordBtn = page.getByRole('button', { name: 'Use a password' });
  if (await passwordBtn.count()) await passwordBtn.click();
  await page.locator('input[type="email"], input[autocomplete="username"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

async function waitForHomeOrToday(page) {
  await page.waitForTimeout(1500);
  const address = page.getByTestId('home-address');
  if (await address.count()) return 'add-home';
  if (await page.getByRole('heading', { name: /Today|Homebook|77 HB Phone Test/ }).count()) return 'today';
  if (page.url().includes('#/sp')) return 'provider';
  return 'unknown';
}

async function createHome(page) {
  const state = await waitForHomeOrToday(page);
  if (state === 'today') return;
  const address = page.getByTestId('home-address');
  await address.waitFor({ timeout: 20000 });
  await address.fill(HOME_ADDRESS);
  await page.getByRole('button', { name: /Open Today/ }).click();
  await page.waitForTimeout(2500);
  await page.goto(`${BASE}#/`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
}

async function addNote(page) {
  await page.goto(`${BASE}#/knowledge/new`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const title = page.getByLabel('Title').or(page.locator('input').first());
  if (await page.getByLabel('Title').count()) await page.getByLabel('Title').fill('Phone frame test note');
  else if (await title.count()) await title.fill('Phone frame test note');
  const note = page.getByRole('textbox', { name: 'Note', exact: true });
  if (await note.count()) await note.fill('Layout seed note for 77 HB Phone Test.');
  const save = page.getByRole('button', { name: 'Save' });
  if (await save.count()) await save.click();
  await page.waitForTimeout(1200);
}

async function addProvider(page, providerEmail) {
  await page.goto(`${BASE}#/providers/new`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await page.getByLabel('Name').fill('HB Phone Cleaner');
  await page.getByLabel('Trade').selectOption({ label: 'Cleaner' }).catch(async () => {
    await page.locator('select').first().selectOption('cleaner');
  });
  const contact = page.getByLabel('Phone or Email');
  if (await contact.count()) await contact.fill(providerEmail);
  const rate = page.getByLabel('Rate');
  if (await rate.count()) await rate.fill('40');
  await page.getByRole('button', { name: /Save & Show Invite QR|Save/ }).click();
  await page.waitForTimeout(2500);
  const url = page.url();
  const spMatch = url.match(/[?&]sp=([^&]+)/);
  return { inviteQrUrl: url, spId: spMatch ? decodeURIComponent(spMatch[1]) : null };
}

async function inviteCoOwner(page, coEmail) {
  await page.goto(`${BASE}#/people?tab=coowners`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await page.getByLabel('Co-owner name').fill('HB Phone Co-owner');
  const emailChannel = page.getByTestId('invite-channel-email');
  if (await emailChannel.count()) await emailChannel.click();
  const emailBox = page.getByRole('textbox', { name: 'Email' }).or(page.getByLabel('Email'));
  await emailBox.first().fill(coEmail);
  await page.getByRole('button', { name: 'Invite co-owner' }).click();
  await page.waitForTimeout(2500);
}

async function addEvent(page) {
  await page.goto(`${BASE}#/schedule`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  const newer = page.getByRole('button', { name: 'New event' });
  if (!(await newer.count())) return;
  await newer.click();
  await page.getByLabel('Title').fill('Phone layout visit');
  const provider = page.getByLabel('Provider');
  if (await provider.count()) {
    const options = await provider.locator('option').allTextContents();
    const match = options.find((text) => /HB Phone Cleaner/i.test(text));
    if (match) await provider.selectOption({ label: match });
  }
  await page.getByRole('button', { name: 'Add event' }).click();
  await page.waitForTimeout(1500);
}

async function sendChat(page) {
  await page.goto(`${BASE}#/messages`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const thread = page.locator('a[href*="#/messages/"], a[href*="/messages/"]').first();
  if (await thread.count()) {
    await thread.click();
    await page.waitForTimeout(800);
    const box = page.locator('textarea, [data-testid="inbox-composer"] textarea, [contenteditable="true"]').first();
    if (await box.count()) {
      await box.fill('Phone layout seed message for 77 HB Phone Test.');
      const send = page.getByRole('button', { name: /Send/i }).first();
      if (await send.count()) await send.click();
      await page.waitForTimeout(1000);
    }
  }
}

async function acceptInvite(page, email, inviteUrl) {
  await signInUi(page, email);
  await page.waitForTimeout(2000);
  await page.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const accept = page.getByTestId('invite-open-packet').or(page.getByRole('button', { name: /Accept/ }));
  if (await accept.count()) {
    await accept.first().click();
    await page.waitForTimeout(2500);
  }
  const open = page.getByTestId('open-my-home').or(page.getByRole('button', { name: /Open/ }));
  if (await open.count()) {
    await open.first().click();
    await page.waitForTimeout(1500);
  }
}

async function discover(page) {
  return page.evaluate(() => {
    const hrefs = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '');
    const ids = {
      providers: [...new Set(hrefs.flatMap((h) => {
        const m = h.match(/providers\/([^/?#]+)/);
        return m ? [m[1]] : [];
      }))],
      threads: [...new Set(hrefs.flatMap((h) => {
        const m = h.match(/messages\/([^/?#]+)/);
        return m ? [m[1]] : [];
      }))],
      visits: [...new Set(hrefs.flatMap((h) => {
        const m = h.match(/visits\/([^/?#]+)/);
        return m ? [m[1]] : [];
      }))],
      notes: [...new Set(hrefs.flatMap((h) => {
        const m = h.match(/(?:knowledge|note)\/([^/?#]+)/);
        return m && m[1] !== 'new' && m[1] !== 'proposals' && m[1] !== 'dictate' ? [m[1]] : [];
      }))],
      invoices: [...new Set(hrefs.flatMap((h) => {
        const m = h.match(/invoice\/([^/?#]+)/);
        return m ? [m[1]] : [];
      }))],
    };
    const body = document.body?.innerText?.slice(0, 500) || '';
    return { hrefs: hrefs.slice(0, 80), ids, body, url: location.href, title: document.title };
  });
}

async function main() {
  console.log('Creating temp inboxes and accounts…');
  const reuseOwner = process.env.HB_OWNER_EMAIL;
  const reuseCo = process.env.HB_CO_EMAIL;
  const reuseSp = process.env.HB_SP_EMAIL;
  const owner = reuseOwner ? await signInExisting(reuseOwner) : await signUpFresh();
  const co = reuseCo ? await signInExisting(reuseCo) : await signUpFresh();
  const sp = reuseSp ? await signInExisting(reuseSp) : await signUpFresh();
  const ownerEmail = owner.email;
  const coEmail = co.email;
  const spEmail = sp.email;
  console.log({ ownerEmail, coEmail, spEmail });
  console.log('Accounts confirmed');

  const browser = await chromium.launch();
  const ownerCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ownerPage = await ownerCtx.newPage();
  await signInUi(ownerPage, owner.email);
  await createHome(ownerPage);
  await ownerPage.screenshot({ path: join(ROOT, 'screenshots', 'setup-owner-today.png'), fullPage: true });
  const todayText = await ownerPage.locator('body').innerText();
  if (!/77 HB Phone Test/.test(todayText) && !(await ownerPage.getByTestId('home-address').count())) {
    console.log('Today text snippet:', todayText.slice(0, 400));
  }

  await addNote(ownerPage);
  const providerInfo = await addProvider(ownerPage, sp.email);
  await ownerPage.screenshot({ path: join(ROOT, 'screenshots', 'setup-invite-qr.png'), fullPage: true });
  await sleep(10000);
  await inviteCoOwner(ownerPage, co.email);
  await addEvent(ownerPage);
  await sendChat(ownerPage);

  await ownerPage.goto(`${BASE}#/people`, { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForTimeout(1000);
  const ownerDiscover = await discover(ownerPage);
  await ownerPage.goto(`${BASE}#/messages`, { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForTimeout(1000);
  const msgDiscover = await discover(ownerPage);
  await ownerPage.goto(`${BASE}#/schedule`, { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForTimeout(1000);
  const schedDiscover = await discover(ownerPage);
  await ownerPage.goto(`${BASE}#/house`, { waitUntil: 'domcontentloaded' });
  await ownerPage.waitForTimeout(1000);
  const houseDiscover = await discover(ownerPage);

  const inviteQr = providerInfo.inviteQrUrl;
  let helperInviteUrl = null;
  const tokenFromPage = await ownerPage.evaluate(() => {
    const text = document.body.innerText;
    const hash = location.hash;
    return { text: text.slice(0, 800), hash };
  });
  await ownerPage.goto(inviteQr.startsWith('http') ? inviteQr : `${BASE}${inviteQr.replace(/^\//, '')}`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
  await ownerPage.waitForTimeout(1500);
  const qrText = await ownerPage.locator('body').innerText();
  const tokenMatch = qrText.match(/#\/invite\/([A-Za-z0-9._-]+)/) || qrText.match(/invite\/([A-Za-z0-9._-]{8,})/);
  if (tokenMatch) helperInviteUrl = `${BASE}#/invite/${tokenMatch[1]}`;

  // Prefer invite mail if the QR page did not expose a token.
  if (!helperInviteUrl) {
    try {
      const mail = await waitForMail(sp.email, (m) => /invite/i.test(`${m.subject} ${m.body_text} ${m.body_html}`), 30000);
      const url = extractUrl(mail);
      if (url) helperInviteUrl = url.includes('#') ? url : `${BASE}#/invite/${url.split('/').pop()}`;
    } catch (err) {
      console.log('No provider invite mail yet:', err.message);
    }
  }

  let coInviteUrl = null;
  try {
    const mail = await waitForMail(co.email, (m) => /invite|co-owner|homebook/i.test(`${m.subject} ${m.body_text} ${m.body_html}`), 45000);
    const url = extractUrl(mail);
    if (url) {
      const token = url.match(/invite\/([A-Za-z0-9._-]+)/) || url.match(/i\/([A-Za-z0-9._-]+)/);
      coInviteUrl = token ? `${BASE}#/invite/${token[1]}` : url;
    }
  } catch (err) {
    console.log('No co-owner invite mail yet:', err.message);
  }

  await ownerCtx.storageState({ path: join(STATE_DIR, 'owner.json') });

  const spCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const spPage = await spCtx.newPage();
  if (helperInviteUrl) {
    await acceptInvite(spPage, sp.email, helperInviteUrl);
  } else {
    await signInUi(spPage, sp.email);
    await spPage.waitForTimeout(2000);
  }
  await spPage.screenshot({ path: join(ROOT, 'screenshots', 'setup-provider.png'), fullPage: true });
  await spCtx.storageState({ path: join(STATE_DIR, 'provider.json') });
  const spDiscover = await discover(spPage);

  const coCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const coPage = await coCtx.newPage();
  if (coInviteUrl) {
    await acceptInvite(coPage, co.email, coInviteUrl);
  } else {
    await signInUi(coPage, co.email);
    await coPage.waitForTimeout(2000);
  }
  await coPage.screenshot({ path: join(ROOT, 'screenshots', 'setup-coowner.png'), fullPage: true });
  await coCtx.storageState({ path: join(STATE_DIR, 'coowner.json') });
  const coDiscover = await discover(coPage);

  const secrets = {
    password: PASSWORD,
    homeAddress: HOME_ADDRESS,
    homeName: '77 HB Phone Test',
    owner,
    co,
    sp,
    helperInviteUrl,
    coInviteUrl,
    providerInfo,
    discovered: {
      ownerPeople: ownerDiscover.ids,
      ownerMessages: msgDiscover.ids,
      ownerSchedule: schedDiscover.ids,
      ownerHouse: houseDiscover.ids,
      provider: spDiscover.ids,
      coowner: coDiscover.ids,
    },
    urls: {
      ownerToday: ownerPage.url(),
      provider: spPage.url(),
      coowner: coPage.url(),
    },
    snippets: {
      ownerToday: todayText.slice(0, 300),
      qr: qrText.slice(0, 400),
      provider: (await spPage.locator('body').innerText()).slice(0, 300),
      coowner: (await coPage.locator('body').innerText()).slice(0, 300),
      tokenFromPage,
    },
  };
  writeFileSync(join(STATE_DIR, 'accounts.json'), JSON.stringify(secrets, null, 2));
  writeFileSync(join(ROOT, 'setup-summary.json'), JSON.stringify({
    homeName: secrets.homeName,
    homeAddress: secrets.homeAddress,
    ownerEmail: owner.email,
    coEmail: co.email,
    spEmail: sp.email,
    helperInviteUrl,
    coInviteUrl,
    discovered: secrets.discovered,
    urls: secrets.urls,
    snippets: secrets.snippets,
  }, null, 2));
  console.log(JSON.stringify({
    owner: owner.email,
    co: co.email,
    sp: sp.email,
    helperInviteUrl,
    coInviteUrl,
    discovered: secrets.discovered,
    urls: secrets.urls,
  }, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
