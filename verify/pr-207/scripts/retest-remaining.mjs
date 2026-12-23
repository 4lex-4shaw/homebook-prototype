import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, gotoHashLive, openInboxThread, shot, visibleText,
  signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const PHOTO = '/tmp/hb207-photo.png';
const browser = await launch('chromium');

async function session(email) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (d) => d.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1600);
  const btn = ctx.page.getByRole('button', { name: /77 HB Test Lane|HB Test Nickname/ });
  if (await btn.count()) {
    await btn.first().click();
    await ctx.page.waitForTimeout(1400);
  }
  return ctx;
}

async function step(id, fn) {
  try {
    await fn();
  } catch (error) {
    record(id, { single: 'FAIL', error: String(error), retest: true });
    console.error(id, error);
  }
}

async function searchNote(page, needle) {
  await gotoHash(page, `/search?q=${encodeURIComponent(needle)}`);
  await page.waitForTimeout(800);
  return visibleText(page);
}

try {
  const owner = await session(accounts.owner);
  const dana = await session(accounts.dana);
  const pat = await session(accounts.pat);
  const co = await session(accounts.coowner);
  const page = owner.page;

  await step('sync-note', async () => {
    const ownerSearch = await searchNote(page, 'HB207 live note');
    await shot(page, 'sync-note-owner-search-390');
    const patSearch = await searchNote(pat.page, 'HB207 live note');
    await shot(pat.page, 'sync-note-pat-search-390');
    const coSearch = await searchNote(co.page, 'HB207 live note');
    await shot(co.page, 'sync-note-co-search-390');
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const danaOwner = await visibleText(page);
    const ownerHas = /HB207 live note/.test(ownerSearch);
    const patHas = /HB207 live note/.test(patSearch);
    const coHas = /HB207 live note/.test(coSearch);
    record('sync-note', {
      single: ownerHas && (patHas || /HB207 live note/.test(danaOwner)) ? 'PASS' : 'FAIL',
      evidence: {
        ownerSearch: ownerSearch.slice(0, 350),
        patSearch: patSearch.slice(0, 350),
        coSearch: coSearch.slice(0, 350),
        danaOwner: danaOwner.slice(0, 300),
        ownerHas, patHas, coHas,
      },
      shots: ['sync-note-owner-search-390', 'sync-note-pat-search-390', 'sync-note-co-search-390'],
      retest: true,
    });
    record('sync-coowner-note', {
      single: coHas ? 'PASS' : 'FAIL',
      evidence: { coSearch: coSearch.slice(0, 350), coHas },
      retest: true,
    });
  });

  await step('B13', async () => {
    const ownerSearch = await searchNote(page, 'Kitchen espresso tip HB207');
    await shot(page, 'b13-owner-search-390');
    const patSearch = await searchNote(pat.page, 'Kitchen espresso tip HB207');
    await shot(pat.page, 'b13-pat-search-390');
    const danaSearch = await searchNote(dana.page, 'Kitchen espresso tip HB207');
    const ownerHits = (ownerSearch.match(/Kitchen espresso tip HB207/g) || []).length;
    await gotoHash(page, '/house?tab=pending');
    const pending = await visibleText(page);
    record('B13', {
      single: ownerHits === 1 && /Kitchen espresso tip HB207/.test(patSearch) && !/Kitchen espresso tip HB207/.test(danaSearch) && !/Pending •/.test(pending)
        ? 'PASS'
        : ownerHits >= 1 && !/Pending •/.test(pending) ? 'PARTIAL' : 'FAIL',
      evidence: {
        ownerSearch: ownerSearch.slice(0, 400),
        patSearch: patSearch.slice(0, 300),
        danaSearch: danaSearch.slice(0, 300),
        pending: pending.slice(0, 250),
        ownerHits,
      },
      shots: ['b13-owner-search-390', 'b13-pat-search-390', 'b13-after-approve-retry-390'],
      retest: true,
    });
  });

  await step('B7', async () => {
    await openInboxThread(page, 'Dana Walker HB Test');
    await shot(page, 'b7-thread-before-voice-390');
    await page.getByRole('button', { name: 'Voice message' }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'b7-voice-open-390');
    const voiceOpen = await visibleText(page);
    const box = page.locator('textarea.v3-voice-transcript, textarea[aria-label="Live transcript (editable)"]');
    await box.waitFor({ timeout: 8000 });
    await box.fill('HB207 real voice transcript');
    await page.getByRole('button', { name: 'Send voice message' }).click();
    await page.waitForTimeout(1800);
    const after = await visibleText(page);
    await shot(page, 'b7-transcript-sent-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    let danaText = '';
    for (let i = 0; i < 10; i++) {
      danaText = await visibleText(dana.page);
      if (/HB207 real voice transcript/.test(danaText)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b7-dana-transcript-390');
    record('B7', {
      single: /HB207 real voice transcript/.test(after) && /HB207 real voice transcript/.test(danaText) && !/Hi Maria|dishwasher pods/.test(after + danaText)
        ? 'PASS' : 'FAIL',
      evidence: {
        voiceOpen: voiceOpen.slice(0, 250),
        after: after.slice(-350),
        danaText: danaText.slice(-350),
        scripted: /Hi Maria|dishwasher pods/.test(after + danaText),
      },
      shots: ['b7-voice-open-390', 'b7-transcript-sent-390', 'b7-dana-transcript-390'],
      retest: true,
    });
  });

  await step('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.locator('input.note-title').fill('HB207 photo draft title');
    await page.getByRole('textbox', { name: 'Note' }).fill('HB207 photo draft body');
    await shot(page, 'b8-draft-filled-390');
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 8000 }).catch(() => null);
    await page.getByRole('link', { name: /Photo/ }).click();
    const chooser = await chooserPromise;
    if (chooser) await chooser.setFiles(PHOTO);
    else {
      const input = page.locator('input[type="file"]');
      if (await input.count()) await input.setInputFiles(PHOTO);
    }
    await page.waitForTimeout(1500);
    await shot(page, 'b8-annotate-real-photo-390');
    const annotate = await visibleText(page);
    const sample = /Washer Control Dial|sample walkthrough/i.test(annotate);
    if (await page.getByRole('button', { name: 'Attach' }).count()) {
      await page.getByRole('button', { name: 'Attach' }).click();
      await page.waitForTimeout(1000);
    }
    const titleVal = await page.locator('input.note-title').inputValue().catch(() => '');
    const bodyVal = await page.getByRole('textbox', { name: 'Note' }).inputValue().catch(() => '');
    const after = await visibleText(page);
    await shot(page, 'b8-after-attach-retest-390');
    const photoShown = await page.locator('img[alt*="Photo"], img[alt*="Note"], .note-photo, img').count();
    record('B8', {
      single: !sample && titleVal === 'HB207 photo draft title' && bodyVal === 'HB207 photo draft body' ? 'PASS' : 'FAIL',
      evidence: { annotate: annotate.slice(0, 300), sample, titleVal, bodyVal, after: after.slice(0, 350), photoShown, chooser: Boolean(chooser) },
      shots: ['b8-draft-filled-390', 'b8-annotate-real-photo-390', 'b8-after-attach-retest-390'],
      retest: true,
    });
  });

  await step('sync-emergency', async () => {
    await gotoHash(page, '/emergency');
    if (!(await page.getByTestId('emergency-sheet').count())) {
      await page.getByRole('button', { name: 'Open sheet' }).click();
    }
    await page.getByRole('button', { name: 'Add contact or shutoff' }).click();
    await page.locator('[data-testid="emergency-add-form"] input').nth(0).fill('HB207 Super');
    await page.getByPlaceholder('212-555-0160').fill('9175550199');
    await page.getByRole('button', { name: 'Save emergency info' }).click();
    await page.waitForTimeout(1500);
    const ownerEmerg = await visibleText(page);
    await shot(page, 'sync-emergency-saved-390');
    await gotoHashLive(co.page, '/emergency');
    if (!(await co.page.getByTestId('emergency-sheet').count())) {
      await co.page.getByRole('button', { name: 'Open sheet' }).click().catch(() => {});
    }
    let seen = false;
    let ms = 0;
    const start = Date.now();
    for (let i = 0; i < 12; i++) {
      if (/HB207 Super/.test(await visibleText(co.page))) { seen = true; ms = Date.now() - start; break; }
      await co.page.waitForTimeout(1000);
    }
    await shot(co.page, 'sync-emergency-co-390');
    record('sync-emergency', {
      single: /HB207 Super/.test(ownerEmerg) && seen ? 'PASS' : 'FAIL',
      evidence: { ownerEmerg: ownerEmerg.slice(0, 350), co: (await visibleText(co.page)).slice(0, 300), seen, ms },
      shots: ['sync-emergency-saved-390', 'sync-emergency-co-390'],
      retest: true,
    });
  });

  await step('sync-profile', async () => {
    await gotoHash(pat.page, '/sp/profile');
    await pat.page.getByRole('textbox', { name: 'Venmo Handle' }).fill('@hb207pat');
    await pat.page.getByRole('textbox', { name: 'Phone', exact: true }).fill('9175550101');
    await pat.page.getByRole('button', { name: 'Save Profile Changes' }).click();
    await pat.page.waitForTimeout(1800);
    const notice = await visibleText(pat.page);
    await gotoHash(pat.page, '/sp/profile');
    const value = await pat.page.getByRole('textbox', { name: 'Venmo Handle' }).inputValue();
    await shot(pat.page, 'sync-profile-pat-retest-390');
    await gotoHashLive(page, `/providers/${tokens.patId || ''}`);
    record('sync-profile', {
      single: value.includes('hb207pat') ? 'PASS' : 'FAIL',
      evidence: { value, notice: notice.slice(0, 300), profile: (await visibleText(pat.page)).slice(0, 300) },
      shots: ['sync-profile-pat-retest-390'],
      retest: true,
    });
  });

  await step('sync-rate', async () => {
    await gotoHash(page, `/providers/${tokens.danaId}/edit`);
    await page.getByRole('textbox', { name: 'Hourly Rate' }).fill('42');
    const save = page.getByRole('button', { name: /Save/i });
    if (await save.count()) await save.first().click();
    await page.waitForTimeout(1500);
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const ownerProfile = await visibleText(page);
    await gotoHash(dana.page, '/sp/profile');
    let danaProfile = await visibleText(dana.page);
    for (let i = 0; i < 8; i++) {
      danaProfile = await visibleText(dana.page);
      if (/\$42/.test(danaProfile)) break;
      await dana.page.waitForTimeout(1000);
      await gotoHash(dana.page, '/sp/profile');
    }
    await shot(dana.page, 'sync-rate-dana-retest-390');
    record('sync-rate', {
      single: /\$42/.test(ownerProfile) && /\$42/.test(danaProfile) ? 'PASS' : /\$42/.test(ownerProfile) ? 'FAIL' : 'FAIL',
      evidence: { ownerProfile: ownerProfile.slice(0, 280), danaProfile: danaProfile.slice(0, 280) },
      shots: ['sync-rate-dana-retest-390'],
      retest: true,
    });
  });

  await step('B2', async () => {
    await gotoHash(page, `/providers/${tokens.danaId}`);
    const book = page.getByRole('link', { name: /Book|Request a different time/ });
    if (await page.getByRole('link', { name: /Book/ }).count()) {
      await page.getByRole('link', { name: /Book/ }).first().click();
      await page.waitForTimeout(800);
    }
    const different = page.getByRole('link', { name: /different time/i });
    if (await different.count()) await different.first().click();
    else await gotoHash(page, `/book/${tokens.danaId}`);
    await page.waitForTimeout(600);
    const date = page.locator('input[type="date"]');
    if (await date.count()) await date.fill('2026-12-31');
    const time = page.locator('input[type="time"]');
    if (await time.count()) await time.fill('15:00');
    const note = page.locator('textarea').last();
    if (await note.count()) await note.fill('HB207 B2 retest different time');
    await shot(page, 'b2-request-form-390');
    if (await page.getByRole('button', { name: 'Send request' }).count()) {
      await page.getByRole('button', { name: 'Send request' }).click();
      await page.waitForTimeout(1500);
    }
    const ownerThread = await visibleText(page);
    await shot(page, 'b2-owner-request-retest-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    await dana.page.waitForTimeout(2000);
    const danaThread = await visibleText(dana.page);
    await shot(dana.page, 'b2-dana-request-retest-390');
    const canAnswer = await dana.page.getByRole('button', { name: /Accept|Decline|Send these times/ }).count();
    let afterAccept = '';
    if (await dana.page.getByRole('button', { name: 'Accept' }).count()) {
      await dana.page.getByRole('button', { name: 'Accept' }).last().click();
      await dana.page.waitForTimeout(2000);
      afterAccept = await visibleText(dana.page);
      await shot(dana.page, 'b2-dana-after-accept-retest-390');
    }
    await gotoHash(page, '/schedule');
    const ownerSched = await visibleText(page);
    record('B2', {
      single: canAnswer > 0 && /Accept/.test(danaThread) ? 'PASS' : 'FAIL',
      evidence: {
        ownerThread: ownerThread.slice(-400),
        danaThread: danaThread.slice(-450),
        canAnswer,
        afterAccept: afterAccept.slice(0, 350),
        ownerSched: ownerSched.slice(0, 350),
      },
      shots: ['b2-request-form-390', 'b2-owner-request-retest-390', 'b2-dana-request-retest-390', 'b2-dana-after-accept-retest-390'],
      retest: true,
    });
  });

  await step('B6', async () => {
    await gotoHash(pat.page, '/sp');
    await shot(pat.page, 'b6-pat-today-retest-390');
    const arrive = pat.page.getByRole('link', { name: /I’ve arrived|I've arrived/ });
    if (await arrive.count()) {
      await arrive.click();
      await pat.page.waitForTimeout(1200);
    }
    await shot(pat.page, 'b6-pat-visit-retest-390');
    if (await pat.page.getByRole('link', { name: 'Confirm this visit' }).count()) {
      await pat.page.getByRole('link', { name: 'Confirm this visit' }).click();
      await pat.page.waitForTimeout(800);
      if (await pat.page.getByRole('button', { name: 'Confirm' }).count()) {
        await pat.page.getByRole('button', { name: 'Confirm' }).click();
        await pat.page.waitForTimeout(1200);
      }
    }
    if (await pat.page.getByTestId('check-in').count()) {
      await pat.page.getByTestId('check-in').click();
      await pat.page.waitForTimeout(1200);
    }
    const live = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-checked-in-390');
    const leave = pat.page.locator('[data-testid="before-you-leave"] button.task-row');
    const leaveCount = await leave.count();
    for (let i = 0; i < leaveCount; i++) {
      const row = leave.nth(i);
      if (!(await row.isDisabled())) await row.click();
    }
    await gotoHashLive(page, '/');
    if (await pat.page.getByTestId('check-out').count()) {
      await pat.page.getByTestId('check-out').click();
      await pat.page.waitForTimeout(1800);
    }
    const clock = await visibleText(pat.page);
    await shot(pat.page, 'b6-clockout-retest-390');
    if (await pat.page.getByRole('link', { name: /Send this invoice|Add to draft/i }).count()) {
      await pat.page.getByRole('link', { name: /Add to draft invoice/i }).click().catch(async () => {
        await pat.page.getByRole('link', { name: /Send this invoice/i }).click();
      });
      await pat.page.waitForTimeout(800);
    }
    if (await pat.page.getByRole('link', { name: /Push Invoice/i }).count()) {
      await pat.page.getByRole('link', { name: /Push Invoice/i }).click();
      await pat.page.waitForTimeout(800);
    }
    if (await pat.page.getByRole('button', { name: /Push Invoice/i }).count()) {
      await pat.page.getByRole('button', { name: /Push Invoice/i }).click();
      await pat.page.waitForTimeout(1800);
    }
    const pushed = await visibleText(pat.page);
    await shot(pat.page, 'b6-invoice-pushed-390');
    let ownerToday = await visibleText(page);
    for (let i = 0; i < 8; i++) {
      ownerToday = await visibleText(page);
      if (/checked out|Complete|invoice/i.test(ownerToday)) break;
      await page.waitForTimeout(1000);
    }
    await gotoHash(page, '/wallet');
    await page.waitForTimeout(2500);
    const wallet = await visibleText(page);
    await shot(page, 'b6-owner-wallet-retest-390');
    await gotoHash(pat.page, '/sp/payments');
    const patWallet = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-wallet-retest-390');
    const invented = /\$123\.75|Chelsea|\$387|Trader Joe/.test(clock + wallet + patWallet + pushed);
    const invoiced = /INVOICES TO PAY \([1-9]/.test(wallet) || /Invoice from/.test(wallet);
    record('B6', {
      single: invented ? 'FAIL' : invoiced ? 'PASS' : /Clocked Out|Complete/.test(clock) ? 'PARTIAL' : 'FAIL',
      evidence: { live: live.slice(0, 300), clock: clock.slice(0, 400), pushed: pushed.slice(0, 300), wallet: wallet.slice(0, 350), patWallet: patWallet.slice(0, 300), invented, invoiced, ownerToday: ownerToday.slice(0, 250) },
      shots: ['b6-pat-today-retest-390', 'b6-pat-checked-in-390', 'b6-clockout-retest-390', 'b6-invoice-pushed-390', 'b6-owner-wallet-retest-390'],
      retest: true,
    });
    record('sync-checkout', {
      single: /checked out|Complete|Here now|Visit checked out/i.test(ownerToday) ? 'PASS' : 'FAIL',
      evidence: { ownerToday: ownerToday.slice(0, 350) },
      retest: true,
    });
    record('sync-invoice', {
      single: invoiced ? 'PASS' : 'FAIL',
      evidence: { wallet: wallet.slice(0, 350), invoiced },
      retest: true,
    });
  });

  await step('B18', async () => {
    await gotoHash(page, '/knowledge/new?once=1');
    const form = await visibleText(page);
    await shot(page, 'b18-form-retest-390');
    const emptyPin = /Pin to Thursday/.test(form) && !/Pat Cleaner|Dana Walker/.test(form);
    if (await page.getByRole('textbox', { name: 'Note' }).count()) {
      await page.getByRole('textbox', { name: 'Note' }).fill('HB207 one-time for Pat only');
    }
    const visitPick = page.locator('select, button, label').filter({ hasText: /Pat Cleaner/ });
    if (await visitPick.count()) await visitPick.first().click();
    if (await page.getByRole('button', { name: /Pin to this visit/ }).count()) {
      await page.getByRole('button', { name: /Pin to this visit/ }).click();
      await page.waitForTimeout(1500);
    }
    await gotoHash(pat.page, '/house?tab=onetime');
    await pat.page.waitForTimeout(2000);
    const patOnce = await visibleText(pat.page);
    await gotoHash(dana.page, '/house?tab=onetime');
    await dana.page.waitForTimeout(2000);
    const danaOnce = await visibleText(dana.page);
    await shot(pat.page, 'b18-pat-onetime-390');
    await shot(dana.page, 'b18-dana-onetime-390');
    record('B18', {
      single: !emptyPin && /HB207 one-time for Pat only/.test(patOnce) && !/HB207 one-time for Pat only/.test(danaOnce) ? 'PASS' : 'FAIL',
      evidence: { form: form.slice(0, 400), emptyPin, patOnce: patOnce.slice(0, 300), danaOnce: danaOnce.slice(0, 300) },
      shots: ['b18-form-retest-390', 'b18-pat-onetime-390', 'b18-dana-onetime-390'],
      retest: true,
    });
  });

  await step('B17', async () => {
    await gotoHash(page, '/people');
    await page.waitForTimeout(1500);
    const people = await visibleText(page);
    await shot(page, 'b17-people-retest-390');
    const patInvited = /Pat Cleaner HB Test[\s\S]{0,80}Invited/.test(people);
    const danaInvited = /Dana Walker HB Test[\s\S]{0,80}Invited/.test(people);
    record('B17', {
      single: !patInvited && !danaInvited && /Active/.test(people) ? 'PASS' : 'FAIL',
      evidence: { people: people.slice(0, 500), patInvited, danaInvited },
      shots: ['b17-people-retest-390'],
      retest: true,
    });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('retest-remaining done');
} catch (error) {
  console.error(error);
  record('retest-remaining-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
