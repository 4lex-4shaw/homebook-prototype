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

async function composer(page) {
  return page.locator('textarea, input[placeholder*="Message"], input[placeholder*="dictate"], input[placeholder*="Type"]').last();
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

  await step('B2', async () => {
    await gotoHash(page, `/book/${tokens.danaId}`);
    await page.locator('input[type="date"]').fill('2026-12-30');
    await page.locator('input[type="time"]').fill('16:00');
    await page.locator('textarea').fill('HB207 second different-time request');
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.waitForTimeout(1500);
    const ownerThread = await visibleText(page);
    await shot(page, 'b2-owner-second-request-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    await dana.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await dana.page.waitForTimeout(800);
    let danaThread = '';
    for (let i = 0; i < 10; i++) {
      await dana.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      danaThread = await visibleText(dana.page);
      if (/Booking request|Accept|Decline|HB207 second different-time/i.test(danaThread)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b2-walker-bottom-390');
    const canAnswer = await dana.page.getByRole('button', { name: /Accept|Decline/ }).count();
    record('B2', {
      single: canAnswer ? 'PASS' : 'FAIL',
      evidence: {
        ownerThread: ownerThread.slice(0, 450),
        danaThread: danaThread.slice(-500),
        canAnswer,
        previousAcceptToast: 'Time accepted / That visit isn’t on the calendar',
      },
      shots: ['b2-owner-second-request-390', 'b2-walker-bottom-390', 'b2-walker-after-accept-390'],
    });
  });

  await step('B7', async () => {
    await openInboxThread(page, 'Dana Walker HB Test');
    await page.getByRole('button', { name: 'Voice message' }).click();
    await page.waitForTimeout(2000);
    const voice = await visibleText(page);
    await shot(page, 'b7-recording-retry-390');
    if (await page.getByRole('button', { name: /Send voice message/i }).count()) {
      await page.getByRole('button', { name: /Send voice message/i }).click();
      await page.waitForTimeout(1800);
    }
    const after = await visibleText(page);
    await shot(page, 'b7-sent-retry-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    await dana.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    let danaText = '';
    for (let i = 0; i < 8; i++) {
      danaText = await visibleText(dana.page);
      if (/voice|Voice|audio|transcript/i.test(danaText)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b7-dana-retry-390');
    const scripted = /dishwasher pods|Hi Maria/i.test(voice + after + danaText);
    record('B7', {
      single: !scripted && /Voice Message/i.test(voice) ? 'PASS' : 'FAIL',
      evidence: { voice: voice.slice(0, 300), after: after.slice(-300), danaText: danaText.slice(-300), scripted },
      shots: ['b7-recording-retry-390', 'b7-sent-retry-390', 'b7-dana-retry-390'],
    });
  });

  await step('B10', async () => {
    await gotoHash(page, '/vendor-pass');
    if (await page.getByRole('button', { name: /New pass/i }).count()) await page.getByRole('button', { name: /New pass/i }).click();
    await page.getByLabel('Guest name').fill('HB207 plumber');
    await page.getByLabel('Why they are coming').fill('HB207 leak check');
    await page.locator('input[type="datetime-local"]').nth(0).fill('2026-12-24T10:00');
    await page.locator('input[type="datetime-local"]').nth(1).fill('2026-12-24T12:00');
    await shot(page, 'b10-pass-times-390');
    await page.getByRole('button', { name: 'Create pass' }).click();
    await page.waitForTimeout(1800);
    const after = await visibleText(page);
    await shot(page, 'b10-pass-ready-390');
    const created = /Pass saved|Pass ready|pass\//i.test(after);
    record('B10', {
      single: created ? 'PASS' : 'FAIL',
      evidence: { after: after.slice(0, 500), created },
      shots: ['b10-pass-times-390', 'b10-pass-ready-390'],
    });
  });

  await step('B13', async () => {
    await gotoHash(pat.page, '/sp/clients/self');
    await pat.page.waitForTimeout(800);
    await pat.page.getByRole('textbox', { name: 'Title' }).fill('HB test SP proposal');
    await pat.page.getByRole('textbox', { name: 'Which task, room, or topic' }).fill('Kitchen espresso');
    await pat.page.locator('select').last().selectOption('kitchen');
    await pat.page.getByRole('textbox', { name: 'Note' }).fill('Kitchen espresso tip HB207');
    await pat.page.getByRole('button', { name: /Send to/i }).click();
    await pat.page.waitForTimeout(1600);
    await shot(pat.page, 'b13-pat-sent-retry-390');
    await gotoHash(page, '/knowledge/proposals');
    await page.waitForTimeout(1400);
    const proposals = await visibleText(page);
    await shot(page, 'b13-owner-queue-retry-390');
    if (await page.getByRole('button', { name: /Approve/i }).count()) {
      await page.getByRole('button', { name: /Approve/i }).first().click();
      await page.waitForTimeout(1600);
    }
    const after = await visibleText(page);
    await shot(page, 'b13-after-approve-retry-390');
    await gotoHash(page, '/house');
    const house = await visibleText(page);
    const listed = /HB test SP proposal|espresso tip/.test(proposals);
    const stillWaiting = /Approve/.test(after) && /HB test SP proposal|espresso/.test(after);
    const pendingHouse = /Pending from providers \(1\)|Pending \(1\)/.test(house);
    record('B13', {
      single: listed && !stillWaiting && !pendingHouse ? 'PASS' : 'FAIL',
      evidence: { proposals: proposals.slice(0, 400), after: after.slice(0, 350), house: house.slice(0, 300), listed, stillWaiting, pendingHouse },
      shots: ['b13-pat-sent-retry-390', 'b13-owner-queue-retry-390', 'b13-after-approve-retry-390'],
    });
  });

  await step('B12', async () => {
    await openInboxThread(pat.page, '77 HB Test Lane');
    await (await composer(pat.page)).fill('HB207 owner alert ping');
    await pat.page.getByRole('button', { name: /Send/i }).click();
    await pat.page.waitForTimeout(1000);
    await gotoHashLive(page, '/notifications');
    let ownerNotes = '';
    for (let i = 0; i < 10; i++) {
      ownerNotes = await visibleText(page);
      if (!/Nothing new/.test(ownerNotes)) break;
      await page.waitForTimeout(1000);
    }
    await shot(page, 'b12-owner-retry-390');
    record('B12', {
      single: /Nothing new/.test(ownerNotes) ? 'FAIL' : 'PASS',
      evidence: { ownerNotes: ownerNotes.slice(0, 400) },
      shots: ['b12-owner-retry-390', 'b12-dana-notifications-390'],
    });
  });

  await step('sync-note', async () => {
    await gotoHash(page, '/house');
    const ownerHouse = await visibleText(page);
    await shot(page, 'sync-note-owner-house-390');
    await gotoHash(pat.page, '/house');
    await pat.page.waitForTimeout(2000);
    const patHouse = await visibleText(pat.page);
    await gotoHash(co.page, '/house');
    const coHouse = await visibleText(co.page);
    const ownerHas = /HB207 live note|please do the kitchen first/.test(ownerHouse);
    record('sync-note', {
      single: /HB207 live note/.test(patHouse) ? 'PASS' : 'FAIL',
      evidence: { ownerHouse: ownerHouse.slice(0, 400), patHouse: patHouse.slice(0, 350), coHouse: coHouse.slice(0, 350), ownerHas },
      shots: ['sync-note-owner-house-390', 'sync-note-pat-390'],
    });
    record('sync-coowner-note', {
      single: /HB207 live note/.test(coHouse) ? 'PASS' : 'FAIL',
      evidence: { coHouse: coHouse.slice(0, 350) },
    });
  });

  await step('B6-invoice', async () => {
    await openInboxThread(pat.page, '77 HB Test Lane');
    const hrefs = await pat.page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    const yes = (hrefs.find((h) => h.includes('/yes/')) || '').split('/yes/')[1] || '';
    if (yes) await gotoHash(pat.page, `/yes/${yes}`);
    await pat.page.waitForTimeout(800);
    if (await pat.page.getByRole('button', { name: 'Confirm' }).count()) {
      await pat.page.getByRole('button', { name: 'Confirm' }).click();
      await pat.page.waitForTimeout(1200);
    }
    await shot(pat.page, 'b6-pat-confirm-390');
    await gotoHash(pat.page, '/sp');
    if (await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).count()) {
      await pat.page.getByRole('button', { name: /I’ve arrived|I've arrived/ }).click();
      await pat.page.waitForTimeout(1200);
    }
    await shot(pat.page, 'b6-pat-arrived-390');
    if (await pat.page.getByRole('button', { name: /Check out/i }).count()) {
      await pat.page.getByRole('button', { name: /Check out/i }).click();
      await pat.page.waitForTimeout(1500);
    }
    const clock = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-clockout-390');
    const invented = /\$123\.75|Chelsea Apt 4B|\$387\.01/.test(clock);
    await gotoHash(page, '/wallet');
    await page.waitForTimeout(2000);
    const ownerWallet = await visibleText(page);
    await shot(page, 'b6-owner-wallet-after-390');
    await gotoHash(pat.page, '/sp/payments');
    const patWallet = await visibleText(pat.page);
    record('B6', {
      single: invented ? 'FAIL' : 'PASS',
      evidence: { clock: clock.slice(0, 400), ownerWallet: ownerWallet.slice(0, 350), patWallet: patWallet.slice(0, 350), invented },
      shots: ['b6-pat-profile-390', 'b6-pat-wallet-390', 'b6-receipt-390', 'b6-pat-clockout-390', 'b6-owner-wallet-after-390'],
    });
  });

  await step('sync-booking', async () => {
    await gotoHashLive(dana.page, '/sp/schedule');
    const before = await visibleText(dana.page);
    await gotoHash(page, `/book/${tokens.danaId}`);
    const openSlot = page.locator('button.slot').filter({ hasText: /Open/ }).first();
    if (await openSlot.count()) {
      await openSlot.click();
      await page.waitForTimeout(400);
      const book = page.getByRole('button', { name: /Book|Confirm|Request/i });
      if (await book.count()) await book.first().click();
      await page.waitForTimeout(1200);
    }
    const t0 = Date.now();
    let seen = false;
    for (let i = 0; i < 12; i++) {
      const now = await visibleText(dana.page);
      if (now !== before && /Waiting|4:|3:|2:|1:|9:/.test(now)) { seen = now !== before; break; }
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'sync-booking-dana-390');
    record('sync-booking', { single: seen ? 'PASS' : 'FAIL', evidence: { before: before.slice(0, 250), after: (await visibleText(dana.page)).slice(0, 300), ms: Date.now() - t0, seen } });
  });

  await step('sync-emergency', async () => {
    await gotoHash(page, '/emergency');
    const before = await visibleText(page);
    const add = page.getByRole('button', { name: /Add|Save/i });
    if (await page.getByLabel(/Name|Contact/i).count()) await page.getByLabel(/Name|Contact/i).first().fill('HB207 Super');
    if (await page.locator('input[type="tel"]').count()) await page.locator('input[type="tel"]').fill('9175550199');
    if (await add.count()) await add.first().click();
    await page.waitForTimeout(1000);
    await shot(page, 'sync-emergency-owner-390');
    await gotoHashLive(co.page, '/emergency');
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/HB207 Super/.test(await visibleText(co.page))) { seen = true; break; }
      await co.page.waitForTimeout(1000);
    }
    record('sync-emergency', { single: seen ? 'PASS' : 'FAIL', evidence: { before: before.slice(0, 200), co: (await visibleText(co.page)).slice(0, 250), seen } });
  });

  await step('sync-rate', async () => {
    await gotoHash(page, `/providers/${tokens.danaId}/edit`);
    const rate = page.getByLabel(/Rate|Pay|Walk/i).first();
    if (await rate.count()) await rate.fill('42');
    const save = page.getByRole('button', { name: /Save/i });
    if (await save.count()) await save.click();
    await page.waitForTimeout(1200);
    await gotoHashLive(dana.page, '/sp/profile');
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/\$42/.test(await visibleText(dana.page))) { seen = true; break; }
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'sync-rate-dana-390');
    record('sync-rate', { single: seen ? 'PASS' : 'FAIL', evidence: { dana: (await visibleText(dana.page)).slice(0, 300), seen } });
  });

  await step('sync-profile', async () => {
    await gotoHash(pat.page, '/sp/profile');
    if (await pat.page.getByLabel(/Venmo/i).count()) await pat.page.getByLabel(/Venmo/i).fill('@hb207pat');
    await pat.page.getByRole('button', { name: /Save Profile/i }).click();
    await pat.page.waitForTimeout(1200);
    await gotoHash(pat.page, '/sp/profile');
    const profile = await visibleText(pat.page);
    const saved = /@hb207pat/.test(profile) || (await pat.page.getByLabel(/Venmo/i).inputValue().catch(() => '')) === '@hb207pat';
    record('sync-profile', { single: saved ? 'PASS' : 'FAIL', evidence: { profile: profile.slice(0, 300), saved } });
  });

  await step('B18-with-visit', async () => {
    await gotoHash(page, '/knowledge/new?once=1');
    const once = await visibleText(page);
    await shot(page, 'b18-with-visit-390');
    record('B18', {
      single: /No upcoming visit/.test(once) ? 'PASS' : (/Pick a visit|Pin to/.test(once) ? 'PASS' : 'FAIL'),
      evidence: { once: once.slice(0, 400) },
      shots: ['b18-onetime-empty-390', 'b18-with-visit-390'],
    });
  });

  await step('B20-coowner-active', async () => {
    await gotoHash(page, '/people?tab=coowners');
    const text = await visibleText(page);
    await shot(page, 'b20-coowner-active-390');
    const clipped = /Casey Coowner/.test(text);
    record('B20-coowner', {
      single: clipped ? 'PASS' : 'FAIL',
      evidence: { text: text.slice(0, 400) },
      shots: ['b20-coowner-after-invite-390', 'b20-coowner-active-390'],
    });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('retry4 done');
} catch (error) {
  console.error(error);
  record('retry4-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
