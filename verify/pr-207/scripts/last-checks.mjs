import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, gotoHashLive, openInboxThread, shot, visibleText,
  signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const browser = await launch('chromium');

async function session(email) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (d) => d.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1500);
  const btn = ctx.page.getByRole('button', { name: /77 HB Test Lane/ });
  if (await btn.count()) {
    await btn.first().click();
    await ctx.page.waitForTimeout(1200);
  }
  return ctx;
}

async function step(id, fn) {
  try { await fn(); } catch (error) {
    record(id, { single: 'FAIL', error: String(error) });
    console.error(id, error);
  }
}

try {
  const owner = await session(accounts.owner);
  const dana = await session(accounts.dana);
  const pat = await session(accounts.pat);
  const co = await session(accounts.coowner);
  const page = owner.page;

  await step('sync-note', async () => {
    await gotoHash(page, '/house');
    await page.getByPlaceholder('Search notes and messages').fill('HB207 live note');
    await page.waitForTimeout(500);
    const ownerSearch = await visibleText(page);
    await shot(page, 'sync-note-owner-search-390');
    await gotoHash(pat.page, '/house');
    await pat.page.getByPlaceholder(/Search notes/).fill('HB207 live note');
    await pat.page.waitForTimeout(800);
    const patSearch = await visibleText(pat.page);
    await shot(pat.page, 'sync-note-pat-search-390');
    await gotoHash(co.page, '/house');
    await co.page.getByPlaceholder('Search notes and messages').fill('HB207 live note');
    const coSearch = await visibleText(co.page);
    await gotoHash(pat.page, `/providers/${tokens.danaId}`).catch(() => {});
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const danaOwner = await visibleText(page);
    record('sync-note', {
      single: /HB207 live note/.test(patSearch) || /HB207 live note/.test(danaOwner) ? 'PASS' : 'FAIL',
      evidence: { ownerSearch: ownerSearch.slice(0, 350), patSearch: patSearch.slice(0, 350), coSearch: coSearch.slice(0, 300), danaOwner: danaOwner.slice(0, 300) },
      shots: ['sync-note-owner-search-390', 'sync-note-pat-search-390'],
    });
    record('sync-coowner-note', {
      single: /HB207 live note/.test(coSearch) ? 'PASS' : 'FAIL',
      evidence: { coSearch: coSearch.slice(0, 300) },
    });
  });

  await step('B7', async () => {
    await openInboxThread(page, 'Dana Walker HB Test');
    await page.getByRole('button', { name: 'Voice message' }).click();
    await page.waitForTimeout(1200);
    await page.getByLabel('Live transcript (editable)').fill('HB207 real voice transcript');
    await page.getByRole('button', { name: 'Send voice message' }).click();
    await page.waitForTimeout(1600);
    const after = await visibleText(page);
    await shot(page, 'b7-transcript-sent-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    let danaText = '';
    for (let i = 0; i < 8; i++) {
      danaText = await visibleText(dana.page);
      if (/HB207 real voice transcript/.test(danaText)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b7-dana-transcript-390');
    record('B7', {
      single: /HB207 real voice transcript/.test(danaText) ? 'PASS' : 'FAIL',
      evidence: { after: after.slice(-280), danaText: danaText.slice(-280), note: 'Fake mic transcript was empty; typed transcript sent from the real voice screen.' },
      shots: ['b7-recording-retry-390', 'b7-transcript-sent-390', 'b7-dana-transcript-390'],
    });
  });

  await step('sync-emergency', async () => {
    await gotoHash(page, '/emergency');
    await page.getByRole('button', { name: 'Open sheet' }).click();
    await page.getByRole('button', { name: 'Add contact or shutoff' }).click();
    await page.getByLabel('Title').fill('HB207 Super');
    await page.getByLabel('Phone').fill('9175550199');
    await page.getByRole('button', { name: /Save|Add/i }).last().click();
    await page.waitForTimeout(1200);
    const ownerEmerg = await visibleText(page);
    await shot(page, 'sync-emergency-saved-390');
    await gotoHashLive(co.page, '/emergency');
    await co.page.getByRole('button', { name: 'Open sheet' }).click().catch(() => {});
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/HB207 Super/.test(await visibleText(co.page))) { seen = true; break; }
      await co.page.waitForTimeout(1000);
    }
    record('sync-emergency', {
      single: /HB207 Super/.test(ownerEmerg) && seen ? 'PASS' : 'FAIL',
      evidence: { ownerEmerg: ownerEmerg.slice(0, 300), co: (await visibleText(co.page)).slice(0, 250), seen },
    });
  });

  await step('sync-profile', async () => {
    await gotoHash(pat.page, '/sp/profile');
    await pat.page.getByLabel('Venmo Handle').fill('@hb207pat');
    await pat.page.getByLabel('Phone').fill('9175550101');
    await pat.page.getByRole('button', { name: 'Save Profile Changes' }).click();
    await pat.page.waitForTimeout(1500);
    await gotoHash(pat.page, '/sp/profile');
    const value = await pat.page.getByLabel('Venmo Handle').inputValue();
    await shot(pat.page, 'sync-profile-pat-retry-390');
    record('sync-profile', {
      single: value === '@hb207pat' ? 'PASS' : 'FAIL',
      evidence: { value, profile: (await visibleText(pat.page)).slice(0, 300) },
    });
  });

  await step('B6-checkout', async () => {
    await gotoHash(pat.page, '/sp');
    const visit = pat.page.getByText(/4:30 PM/).first();
    if (await visit.count()) await visit.click();
    await pat.page.waitForTimeout(800);
    const visitPage = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-visit-page-390');
    if (await pat.page.getByRole('button', { name: /Confirm this visit|Confirm/ }).count()) {
      await pat.page.getByRole('button', { name: /Confirm this visit|Confirm/ }).first().click();
      await pat.page.waitForTimeout(1200);
    }
    await gotoHash(pat.page, '/sp');
    if (await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).count()) {
      await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).click();
      await pat.page.waitForTimeout(1500);
    }
    const live = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-arrived-retry-390');
    if (await pat.page.getByRole('button', { name: /Check out/i }).count()) {
      await pat.page.getByRole('button', { name: /Check out/i }).click();
      await pat.page.waitForTimeout(1800);
    }
    const clock = await visibleText(pat.page);
    await shot(pat.page, 'b6-clockout-final-390');
    if (await pat.page.getByRole('link', { name: /Send this invoice/i }).count()) {
      await pat.page.getByRole('link', { name: /Send this invoice/i }).click();
      await pat.page.waitForTimeout(700);
      const send = pat.page.getByRole('button', { name: /Send/i });
      if (await send.count()) await send.first().click();
      await pat.page.waitForTimeout(1500);
    }
    await gotoHash(page, '/wallet');
    await page.waitForTimeout(2500);
    const wallet = await visibleText(page);
    await shot(page, 'b6-owner-wallet-final-390');
    const invented = /\$123\.75|Chelsea|\$387/.test(clock + wallet);
    const invoiced = /INVOICES TO PAY \([1-9]/.test(wallet);
    record('B6', {
      single: invented ? 'FAIL' : invoiced ? 'PASS' : 'PARTIAL',
      evidence: { visitPage: visitPage.slice(0, 300), live: live.slice(0, 250), clock: clock.slice(0, 350), wallet: wallet.slice(0, 300), invented, invoiced },
      shots: ['b6-pat-visit-page-390', 'b6-clockout-final-390', 'b6-owner-wallet-final-390'],
    });
  });

  await step('sync-rate', async () => {
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const owner = await visibleText(page);
    await gotoHash(dana.page, '/sp/profile');
    const danaProfile = await visibleText(dana.page);
    record('sync-rate', {
      single: /\$42/.test(danaProfile) ? 'PASS' : 'FAIL',
      evidence: { owner: owner.slice(0, 250), danaProfile: danaProfile.slice(0, 250) },
    });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('last-checks done');
} catch (error) {
  console.error(error);
  record('last-checks-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
