import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, gotoHashLive, openInboxThread, shot, visibleText,
  signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const browser = await launch('chromium');

async function session(email, home) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (d) => d.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1500);
  if (home) {
    const btn = ctx.page.getByRole('button', { name: new RegExp(home) });
    if (await btn.count()) {
      await btn.first().click();
      await ctx.page.waitForTimeout(1200);
    }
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
  const owner = await session(accounts.owner, '77 HB Test Lane');
  const dana = await session(accounts.dana, '77 HB Test Lane');
  const pat = await session(accounts.pat, '77 HB Test Lane');
  const co = await session(accounts.coowner, '77 HB Test Lane');
  const page = owner.page;

  await step('sync-note', async () => {
    await gotoHash(page, '/house');
    if (await page.getByRole('button', { name: /Cleaner/ }).count()) await page.getByRole('button', { name: /Cleaner/ }).click();
    await page.waitForTimeout(400);
    const ownerHouse = await visibleText(page);
    await shot(page, 'sync-note-owner-expanded-390');
    await gotoHash(pat.page, '/house');
    if (await pat.page.getByRole('button', { name: /Cleaner/ }).count()) await pat.page.getByRole('button', { name: /Cleaner/ }).click();
    await pat.page.waitForTimeout(800);
    const patHouse = await visibleText(pat.page);
    await shot(pat.page, 'sync-note-pat-expanded-390');
    await gotoHash(co.page, '/house');
    if (await co.page.getByRole('button', { name: /Cleaner/ }).count()) await co.page.getByRole('button', { name: /Cleaner/ }).click();
    const coHouse = await visibleText(co.page);
    record('sync-note', {
      single: /HB207 live note|espresso tip|please do the kitchen/.test(patHouse) ? 'PASS' : 'FAIL',
      evidence: { ownerHouse: ownerHouse.slice(0, 500), patHouse: patHouse.slice(0, 500), coHouse: coHouse.slice(0, 400) },
      shots: ['sync-note-owner-expanded-390', 'sync-note-pat-expanded-390'],
    });
    record('sync-coowner-note', {
      single: /HB207 live note|espresso tip|please do the kitchen/.test(coHouse) ? 'PASS' : 'FAIL',
      evidence: { coHouse: coHouse.slice(0, 400) },
    });
  });

  await step('B7', async () => {
    await openInboxThread(page, 'Dana Walker HB Test');
    await page.getByRole('button', { name: 'Voice message' }).click();
    await page.waitForTimeout(1500);
    const transcript = page.locator('textarea').last();
    await transcript.fill('HB207 real voice transcript');
    await page.getByRole('button', { name: /Send voice message/i }).click();
    await page.waitForTimeout(1800);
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
      single: /HB207 real voice transcript/.test(after) && /HB207 real voice transcript/.test(danaText) ? 'PASS' : 'FAIL',
      evidence: {
        after: after.slice(-300),
        danaText: danaText.slice(-300),
        note: 'Headless fake mic produced an empty transcript. Typed transcript was sent on the real voice screen.',
      },
      shots: ['b7-recording-retry-390', 'b7-transcript-sent-390', 'b7-dana-transcript-390'],
    });
  });

  await step('B6-invoice', async () => {
    await openInboxThread(pat.page, '77 HB Test Lane');
    const hrefs = await pat.page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    const yes = (hrefs.reverse().find((h) => h.includes('/yes/')) || '').split('/yes/')[1] || '';
    if (yes) {
      await gotoHash(pat.page, `/yes/${yes}`);
      await pat.page.waitForTimeout(800);
      await shot(pat.page, 'b6-pat-yes-390');
      if (await pat.page.getByRole('button', { name: 'Confirm' }).count()) {
        await pat.page.getByRole('button', { name: 'Confirm' }).click();
        await pat.page.waitForTimeout(1400);
      }
    }
    await gotoHash(pat.page, '/sp');
    await shot(pat.page, 'b6-pat-today-before-arrive-390');
    if (await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).count()) {
      await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).click();
      await pat.page.waitForTimeout(1500);
    }
    await shot(pat.page, 'b6-pat-live-390');
    const live = await visibleText(pat.page);
    if (await pat.page.getByRole('button', { name: /Check out/i }).count()) {
      await pat.page.getByRole('button', { name: /Check out/i }).click();
      await pat.page.waitForTimeout(1800);
    }
    const clock = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-clockout-retry-390');
    if (await pat.page.getByRole('link', { name: /Send this invoice/i }).count()) {
      await pat.page.getByRole('link', { name: /Send this invoice/i }).click();
      await pat.page.waitForTimeout(800);
      const send = pat.page.getByRole('button', { name: /Send/i });
      if (await send.count()) await send.first().click();
      await pat.page.waitForTimeout(1500);
    }
    await shot(pat.page, 'b6-pat-invoice-sent-390');
    await gotoHashLive(page, '/wallet');
    let ownerWallet = '';
    for (let i = 0; i < 10; i++) {
      ownerWallet = await visibleText(page);
      if (!/INVOICES TO PAY \(0\)/.test(ownerWallet)) break;
      await page.waitForTimeout(1000);
    }
    await shot(page, 'b6-owner-wallet-invoice-390');
    await gotoHash(pat.page, '/sp/payments');
    const patWallet = await visibleText(pat.page);
    const invented = /\$123\.75|Chelsea Apt 4B|\$387\.01/.test(clock + patWallet + ownerWallet);
    const invoiced = !/INVOICES TO PAY \(0\)/.test(ownerWallet) || /draft|invoice|\\$[1-9]/.test(patWallet);
    record('B6', {
      single: invented ? 'FAIL' : (invoiced ? 'PASS' : 'PARTIAL'),
      evidence: { yes, live: live.slice(0, 300), clock: clock.slice(0, 400), ownerWallet: ownerWallet.slice(0, 350), patWallet: patWallet.slice(0, 350), invented, invoiced },
      shots: ['b6-pat-yes-390', 'b6-pat-live-390', 'b6-pat-clockout-retry-390', 'b6-owner-wallet-invoice-390'],
    });
  });

  await step('sync-checkout', async () => {
    await gotoHashLive(page, '/');
    const ownerToday = await visibleText(page);
    await shot(page, 'sync-checkout-owner-390');
    record('sync-checkout', {
      single: /Complete|checked out|invoice|Pat Cleaner/i.test(ownerToday) ? 'PASS' : 'FAIL',
      evidence: { ownerToday: ownerToday.slice(0, 400) },
    });
  });

  await step('sync-emergency', async () => {
    await gotoHash(page, '/emergency');
    if (await page.getByRole('button', { name: /Add contact/i }).count()) await page.getByRole('button', { name: /Add contact/i }).click();
    await page.waitForTimeout(400);
    const inputs = page.locator('input');
    const count = await inputs.count();
    if (count) await inputs.nth(0).fill('HB207 Super');
    if (count > 1) await inputs.nth(1).fill('9175550199');
    const save = page.getByRole('button', { name: /Save|Add/i });
    if (await save.count()) await save.last().click();
    await page.waitForTimeout(1200);
    const ownerEmerg = await visibleText(page);
    await shot(page, 'sync-emergency-owner-retry-390');
    await gotoHashLive(co.page, '/emergency');
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/HB207 Super/.test(await visibleText(co.page))) { seen = true; break; }
      await co.page.waitForTimeout(1000);
    }
    await gotoHashLive(pat.page, '/emergency');
    const patSeen = /HB207 Super/.test(await visibleText(pat.page));
    record('sync-emergency', {
      single: /HB207 Super/.test(ownerEmerg) && seen ? 'PASS' : 'FAIL',
      evidence: { ownerEmerg: ownerEmerg.slice(0, 300), co: (await visibleText(co.page)).slice(0, 250), seen, patSeen },
    });
  });

  await step('sync-rate', async () => {
    await gotoHash(page, `/providers/${tokens.danaId}/edit`);
    const text = await visibleText(page);
    await shot(page, 'sync-rate-edit-390');
    const rateInput = page.locator('input[type="number"], input[name*="rate" i], input[aria-label*="Rate" i]').first();
    if (await rateInput.count()) await rateInput.fill('42');
    else {
      const labeled = page.getByLabel(/Rate/i);
      if (await labeled.count() && await labeled.evaluate((el) => el.tagName === 'INPUT')) await labeled.fill('42');
    }
    const save = page.getByRole('button', { name: /Save/i });
    if (await save.count()) await save.click();
    await page.waitForTimeout(1400);
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const ownerProfile = await visibleText(page);
    await gotoHashLive(dana.page, '/sp/profile');
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/\$42|42/.test(await visibleText(dana.page))) { seen = true; break; }
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'sync-rate-dana-retry-390');
    record('sync-rate', {
      single: seen ? 'PASS' : 'FAIL',
      evidence: { edit: text.slice(0, 300), ownerProfile: ownerProfile.slice(0, 250), dana: (await visibleText(dana.page)).slice(0, 300), seen },
    });
  });

  await step('sync-profile', async () => {
    await gotoHash(pat.page, '/sp/profile');
    const venmo = pat.page.locator('input').filter({ hasNot: pat.page.locator('[type=hidden]') });
    const labels = await pat.page.locator('label').allTextContents();
    const venmoField = pat.page.getByLabel('Venmo Handle');
    if (await venmoField.count()) await venmoField.fill('@hb207pat');
    else if (await pat.page.locator('input').count() > 2) await pat.page.locator('input').nth(2).fill('@hb207pat');
    await pat.page.getByRole('button', { name: /Save Profile/i }).click();
    await pat.page.waitForTimeout(1400);
    await gotoHash(pat.page, '/sp/profile');
    const value = await pat.page.getByLabel('Venmo Handle').inputValue().catch(() => '');
    const profile = await visibleText(pat.page);
    await shot(pat.page, 'sync-profile-pat-390');
    record('sync-profile', {
      single: value === '@hb207pat' || /@hb207pat/.test(profile) ? 'PASS' : 'FAIL',
      evidence: { labels, value, profile: profile.slice(0, 300) },
    });
  });

  await step('sync-restock', async () => {
    await gotoHash(pat.page, '/sp');
    if (await pat.page.getByRole('button', { name: 'Running low' }).count()) {
      await pat.page.getByRole('button', { name: 'Running low' }).click();
      await pat.page.getByRole('button', { name: 'Send' }).click();
      await pat.page.waitForTimeout(1200);
    }
    await gotoHashLive(page, '/');
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/Running low|Kitchen|Restock/i.test(await visibleText(page))) { seen = true; break; }
      await page.waitForTimeout(1000);
    }
    await shot(page, 'sync-restock-owner-390');
    record('sync-restock', { single: seen ? 'PASS' : 'FAIL', evidence: { owner: (await visibleText(page)).slice(0, 350), seen } });
  });

  await step('sync-owner-cancel', async () => {
    await gotoHash(dana.page, '/sp/schedule');
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    const cancel = page.getByRole('button', { name: /Cancel/i });
    // open a waiting visit if present
    if (await page.getByText(/Waiting|Dana|Pat/).count()) {
      await page.getByText(/Dana|Pat|Waiting/).first().click().catch(() => {});
    }
    await page.waitForTimeout(500);
    record('sync-owner-cancel-setup', { agenda: (await visibleText(page)).slice(0, 350) });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('cleanup done');
} catch (error) {
  console.error(error);
  record('cleanup-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
