import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const co = JSON.parse(fs.readFileSync('/tmp/hb207-coowner-invite.json', 'utf8'));
const coToken = (co.inviteUrl || '').split('/invite/')[1];
const qrToken = '869a57e5bc119775a78e46c0a1f536413466';
const browser = await launch('chromium');

async function session(email, home) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (d) => d.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1600);
  if (home) {
    const btn = ctx.page.getByRole('button', { name: new RegExp(home) });
    if (await btn.count()) {
      await btn.first().click();
      await ctx.page.waitForTimeout(1400);
    }
  }
  return ctx;
}

async function openThread(page, name) {
  await gotoHash(page, '/messages');
  await page.waitForTimeout(700);
  const row = page.locator('.card, a, button, .thread-row, li').filter({ hasText: name }).first();
  if (await row.count()) await row.click();
  else await page.getByText(name, { exact: false }).last().click();
  await page.waitForTimeout(900);
}

async function yesTokens(page) {
  return page.locator('a').evaluateAll((as) =>
    as.map((a) => a.getAttribute('href') || '').filter((h) => h.includes('/yes/')).map((h) => h.split('/yes/')[1]),
  );
}

async function step(id, fn) {
  try {
    await fn();
  } catch (error) {
    record(id, { single: 'FAIL', error: String(error) });
    console.error(id, error);
  }
}

try {
  const owner = await session(accounts.owner, '77 HB Test Lane');
  const dana = await session(accounts.dana, '77 HB Test Lane');
  const pat = await session(accounts.pat, '77 HB Test Lane');
  const page = owner.page;

  await step('B17-recheck', async () => {
    await gotoHash(page, '/people');
    await page.waitForTimeout(1200);
    const people = await visibleText(page);
    await shot(page, 'b17-people-recheck-390');
    const patActive = /Pat Cleaner HB Test[\s\S]{0,80}Active/.test(people);
    const danaActive = /Dana Walker HB Test[\s\S]{0,80}Active/.test(people);
    record('B17', {
      single: patActive && danaActive ? 'PASS' : 'FAIL',
      evidence: { people: people.slice(0, 500), patActive, danaActive, recheck: true },
      shots: ['b17-people-recheck-390', 'b17-people-after-accept-390'],
    });
  });

  await step('B5-qr-open', async () => {
    const fresh = await newPhone(browser, 390);
    await gotoHash(fresh.page, `/invite/${qrToken}`);
    await fresh.page.waitForTimeout(1200);
    const text = await visibleText(fresh.page);
    await shot(fresh.page, 'b5-decoded-qr-invite-390');
    const ended = /invite has ended|isn’t valid|not valid/i.test(text);
    const hasHome = /77 HB Test Lane|Pat Cleaner|invite/i.test(text);
    record('B5', {
      single: !ended && hasHome ? 'PASS' : 'FAIL',
      evidence: {
        decoded: `https://4lex-4shaw.github.io/homebook-prototype/#/invite/${qrToken}`,
        localOpen: text.slice(0, 400),
        ended,
        hasHome,
        note: 'QR now carries a token. Payload host is GitHub Pages, not the local preview.',
      },
      shots: ['b5-qr-pat-390', 'b5-decoded-qr-invite-390', 'b5-scan-390'],
    });
    await fresh.context.close();
  });

  await step('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.getByRole('textbox', { name: 'Title' }).fill('HB207 photo draft title');
    await page.locator('a[href="#/annotate"]').first().click();
    await page.waitForTimeout(700);
    const annotate = await visibleText(page);
    await shot(page, 'b8-annotate-empty-390');
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    const choose = page.getByRole('button', { name: /Choose a different photo|Choose a photo|Add a photo/i });
    if (await choose.count()) await choose.first().click();
    const chooser = await chooserPromise;
    if (chooser) await chooser.setFiles('/tmp/hb207-photo.jpg');
    await page.waitForTimeout(800);
    await shot(page, 'b8-annotate-photo-390');
    await page.getByText('← Back').click();
    await page.waitForTimeout(800);
    const titleVal = await page.getByRole('textbox', { name: 'Title' }).inputValue().catch(() => '');
    const afterBack = await visibleText(page);
    await shot(page, 'b8-draft-restored-390');
    await page.locator('a[href="#/walkthrough"]').first().click().catch(async () => {
      await gotoHash(page, '/knowledge/new');
      await page.locator('a[href="#/walkthrough"]').first().click();
    });
    await page.waitForTimeout(700);
    const video = await visibleText(page);
    await shot(page, 'b8-video-390');
    const sample = /Washer Control Dial|sample walkthrough/i.test(annotate + video);
    const restored = titleVal === 'HB207 photo draft title';
    record('B8', {
      single: !sample && restored ? 'PASS' : 'FAIL',
      evidence: { annotate: annotate.slice(0, 300), titleVal, afterBack: afterBack.slice(0, 250), video: video.slice(0, 250), sample, restored, chooser: Boolean(chooser) },
      shots: ['b8-annotate-empty-390', 'b8-annotate-photo-390', 'b8-draft-restored-390', 'b8-video-390'],
    });
  });

  await step('B1', async () => {
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'New event' }).click();
    await page.getByLabel('Title').fill('HB207 B1 weekly walk');
    await page.locator('input[type="date"]').fill('2026-12-29');
    await page.locator('input[type="time"]').nth(0).fill('09:00');
    await page.locator('input[type="time"]').nth(1).fill('10:00');
    const providerSelect = page.locator('select').first();
    const options = await providerSelect.locator('option').allTextContents();
    const danaOpt = options.find((o) => /Dana/.test(o));
    if (danaOpt) await providerSelect.selectOption({ label: danaOpt });
    await page.locator('select').nth(1).selectOption('weekly');
    await shot(page, 'b1-new-event-form-390');
    await page.getByRole('button', { name: 'Add event' }).click();
    await page.waitForTimeout(1800);
    await openThread(page, 'Dana Walker HB Test');
    const firstTokens = await yesTokens(page);
    await shot(page, 'b1-thread-9am-390');
    const oldToken = firstTokens[firstTokens.length - 1];
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.waitForTimeout(500);
    await page.getByText('HB207 B1 weekly walk').first().click();
    await page.waitForTimeout(500);
    if (!(await page.getByRole('button', { name: 'Save event' }).count())) {
      await page.getByText('Edit').first().click();
    }
    await page.locator('input[type="time"]').nth(0).fill('11:00');
    await page.locator('input[type="time"]').nth(1).fill('12:00');
    await shot(page, 'b1-edit-event-390');
    await page.getByRole('button', { name: 'Save event' }).click();
    await page.waitForTimeout(1800);
    await openThread(page, 'Dana Walker HB Test');
    const afterEditTokens = await yesTokens(page);
    await shot(page, 'b1-thread-after-edit-390');
    await gotoHash(page, `/yes/${oldToken}`);
    await page.waitForTimeout(1000);
    const oldPreview = await visibleText(page);
    await shot(page, 'b1-old-confirm-link-390');
    const newToken = afterEditTokens.find((t) => t !== oldToken) || afterEditTokens[afterEditTokens.length - 1];
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.getByText('HB207 B1 weekly walk').first().click();
    await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Delete' }).count())) await page.getByText('Edit').first().click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForTimeout(1600);
    await shot(page, 'b1-after-delete-owner-390');
    await gotoHash(page, `/yes/${newToken}`);
    await page.waitForTimeout(1000);
    let afterDelete = await visibleText(page);
    await shot(page, 'b1-link-after-delete-390');
    if (await page.getByRole('button', { name: 'Confirm' }).count()) {
      await page.getByRole('button', { name: 'Confirm' }).click();
      await page.waitForTimeout(1000);
      afterDelete = await visibleText(page);
      await shot(page, 'b1-confirm-deleted-visit-390');
    }
    const oldDead = /changed or removed|no longer valid|isn’t valid|not valid|cannot confirm/i.test(oldPreview) && !/This visit is booked/i.test(oldPreview);
    const newDead = /changed or removed|no longer valid|isn’t valid|not valid|cannot confirm/i.test(afterDelete) && !/This visit is booked/i.test(afterDelete);
    record('B1', {
      single: oldDead && newDead ? 'PASS' : 'FAIL',
      evidence: { options, firstTokens, afterEditTokens, oldToken, newToken, oldPreview: oldPreview.slice(0, 350), afterDelete: afterDelete.slice(0, 350), oldDead, newDead },
      shots: ['b1-new-event-form-390', 'b1-thread-9am-390', 'b1-old-confirm-link-390', 'b1-link-after-delete-390'],
    });
  });

  await step('B2', async () => {
    await gotoHash(page, `/book/${tokens.danaId}`);
    await page.waitForTimeout(800);
    await page.locator('input[type="date"]').fill('2026-12-30');
    await page.locator('input[type="time"]').fill('15:00');
    await page.locator('textarea').fill('Could we find a time outside the usual grid? HB207');
    await shot(page, 'b2-book-filled-390');
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.waitForTimeout(1800);
    const ownerThread = await visibleText(page);
    await shot(page, 'b2-owner-request-sent-390');
    await openThread(dana.page, '77 HB Test Lane');
    let danaThread = '';
    for (let i = 0; i < 10; i++) {
      danaThread = await visibleText(dana.page);
      if (/Accept|Decline|Booking request|outside the usual|other times/i.test(danaThread)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b2-walker-request-390');
    const canAnswer = /Accept|Decline/i.test(danaThread);
    const ownerWaiting = /waiting on a reply|Waiting for Dana/i.test(ownerThread);
    record('B2', {
      single: canAnswer ? 'PASS' : 'FAIL',
      evidence: { ownerThread: ownerThread.slice(0, 500), danaThread: danaThread.slice(0, 550), canAnswer, ownerWaiting },
      shots: ['b2-book-filled-390', 'b2-owner-request-sent-390', 'b2-walker-request-390'],
    });
  });

  await step('B7-send', async () => {
    await openThread(page, 'Dana Walker HB Test');
    const mic = page.locator('button, a').filter({ hasText: /🎤|Voice|mic/i }).or(page.getByRole('button', { name: /voice|mic|record/i }));
    if (await page.locator('a[href*="voice-message"]').count()) await page.locator('a[href*="voice-message"]').first().click();
    else if (await mic.count()) await mic.last().click();
    await page.waitForTimeout(1500);
    const voice = await visibleText(page);
    await shot(page, 'b7-voice-recording-390');
    const send = page.getByRole('button', { name: /Send voice message/i });
    if (await send.count()) await send.click();
    await page.waitForTimeout(1800);
    const after = await visibleText(page);
    await shot(page, 'b7-voice-sent-390');
    await openThread(dana.page, '77 HB Test Lane');
    let danaHeard = false;
    for (let i = 0; i < 8; i++) {
      const t = await visibleText(dana.page);
      if (/voice|Voice message|audio/i.test(t) && !/dishwasher pods/i.test(t)) { danaHeard = true; break; }
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b7-dana-thread-390');
    const scripted = /dishwasher pods|Hi Maria/i.test(voice + after);
    record('B7', {
      single: !scripted && /Voice Message/i.test(voice) ? (danaHeard ? 'PASS' : 'PARTIAL') : 'FAIL',
      evidence: { voice: voice.slice(0, 300), after: after.slice(0, 300), dana: (await visibleText(dana.page)).slice(0, 300), scripted, danaHeard },
      shots: ['b7-voice-recording-390', 'b7-voice-sent-390', 'b7-dana-thread-390'],
    });
  });

  await step('B11', async () => {
    const second = await session(accounts.second);
    let text = await visibleText(second.page);
    if (/Home address|Add your home|Open Today/i.test(text)) {
      await second.page.getByTestId('home-address').fill(accounts.homeAddress);
      await second.page.getByRole('button', { name: /Open Today/i }).click();
      await second.page.waitForTimeout(2200);
    }
    text = await visibleText(second.page);
    await shot(second.page, 'b11-same-address-390');
    const hasRequest = /Request access/i.test(text);
    if (hasRequest) {
      await second.page.getByRole('button', { name: /Request access/i }).click();
      await second.page.waitForTimeout(1600);
    }
    const afterReq = await visibleText(second.page);
    await shot(second.page, 'b11-after-request-390');
    await gotoHash(page, '/join-requests');
    await page.waitForTimeout(1200);
    const ownerReq = await visibleText(page);
    await shot(page, 'b11-owner-join-requests-390');
    record('B11', {
      single: hasRequest ? 'PASS' : 'FAIL',
      evidence: { after: text.slice(0, 400), afterReq: afterReq.slice(0, 300), ownerReq: ownerReq.slice(0, 350), hasRequest },
      shots: ['b11-same-address-390', 'b11-after-request-390', 'b11-owner-join-requests-390'],
    });
    await second.context.close();
  });

  await step('B10-create', async () => {
    await gotoHash(page, '/vendor-pass');
    await page.waitForTimeout(700);
    const before = await visibleText(page);
    await shot(page, 'b10-vendor-pass-form-390');
    const title = page.getByLabel(/Title|Guest|Name|Vendor/i).first();
    if (await title.count()) await title.fill('HB207 plumber pass');
    const create = page.getByRole('button', { name: /Create|Save|New pass|Make/i });
    if (await create.count()) await create.first().click();
    await page.waitForTimeout(1500);
    const after = await visibleText(page);
    await shot(page, 'b10-vendor-pass-created-390');
    const created = /HB207 plumber pass|pass\/|Copy link|Share/i.test(after) && after !== before;
    record('B10', {
      single: /Create a 1-time vendor pass|Vendor web pass|Guest passes/i.test(before) && (created || /HB207 plumber/.test(after)) ? 'PASS' : ( /Guest passes|Vendor web pass/.test(before) ? 'PARTIAL' : 'FAIL'),
      evidence: { before: before.slice(0, 350), after: after.slice(0, 400), created },
      shots: ['b10-invite-pass-390', 'b10-vendor-pass-form-390', 'b10-vendor-pass-created-390'],
    });
  });

  await step('B13', async () => {
    await gotoHash(pat.page, '/sp/homes');
    await pat.page.waitForTimeout(700);
    if (await pat.page.getByText('77 HB Test Lane').count()) await pat.page.getByText('77 HB Test Lane').first().click();
    await pat.page.waitForTimeout(700);
    let client = await visibleText(pat.page);
    if (!/Suggest/i.test(client)) {
      await gotoHash(pat.page, '/house');
      client = await visibleText(pat.page);
    }
    await shot(pat.page, 'b13-pat-client-390');
    const suggest = pat.page.getByRole('button', { name: /Suggest/i }).or(pat.page.getByText(/Suggest/i));
    if (await suggest.count()) await suggest.first().click();
    await pat.page.waitForTimeout(500);
    if (await pat.page.getByLabel(/Title/i).count()) await pat.page.getByLabel(/Title/i).fill('HB test SP proposal');
    if (await pat.page.locator('textarea').count()) await pat.page.locator('textarea').last().fill('Kitchen espresso tip HB207');
    const send = pat.page.getByRole('button', { name: /Send|Suggest|Submit|Save/i });
    if (await send.count()) await send.last().click();
    await pat.page.waitForTimeout(1600);
    await shot(pat.page, 'b13-pat-suggested-390');
    await gotoHash(page, '/knowledge/proposals');
    await page.waitForTimeout(1500);
    const proposals = await visibleText(page);
    await shot(page, 'b13-owner-proposals-390');
    if (await page.getByRole('button', { name: /Approve/i }).count()) {
      await page.getByRole('button', { name: /Approve/i }).first().click();
      await page.waitForTimeout(1600);
    }
    const after = await visibleText(page);
    await shot(page, 'b13-owner-after-approve-390');
    await gotoHash(page, '/house');
    const house = await visibleText(page);
    const pendingLeft = /Pending\s*[•·]\s*1|Pending •1/.test(after + house);
    const listed = /HB test SP proposal|espresso/.test(proposals + after);
    record('B13', {
      single: listed && !pendingLeft ? 'PASS' : 'FAIL',
      evidence: { client: client.slice(0, 300), proposals: proposals.slice(0, 400), after: after.slice(0, 300), house: house.slice(0, 300), pendingLeft, listed },
      shots: ['b13-pat-client-390', 'b13-owner-proposals-390', 'b13-owner-after-approve-390'],
    });
  });

  await step('B14-provider', async () => {
    await openThread(pat.page, '77 HB Test Lane');
    const thread = await visibleText(pat.page);
    await shot(pat.page, 'b14-pat-thread-390');
    await gotoHash(pat.page, '/sp');
    const today = await visibleText(pat.page);
    const hits = ['Chelsea Apt 4B', 'Alex & Sarah', 'Shared with Sarah', 'Sarah Chen', 'Miso', 'maria@cleanpro', 'HB-2048'].filter((s) => (thread + today).includes(s));
    record('B14-provider', {
      single: hits.length ? 'FAIL' : 'PASS',
      evidence: { thread: thread.slice(0, 350), today: today.slice(0, 250), hits },
      shots: ['b14-pat-thread-390'],
    });
  });

  await step('B12-owner', async () => {
    await openThread(dana.page, '77 HB Test Lane');
    const box = dana.page.locator('textarea, input[placeholder*="Message"]').last();
    await box.fill('HB207 alert ping from Dana');
    await dana.page.getByRole('button', { name: /Send/i }).click();
    await dana.page.waitForTimeout(1200);
    await gotoHash(page, '/notifications');
    let ownerNotes = '';
    for (let i = 0; i < 10; i++) {
      ownerNotes = await visibleText(page);
      if (/HB207 alert ping|New message|Dana/i.test(ownerNotes) && !/^Nothing new/.test(ownerNotes)) break;
      await page.waitForTimeout(1000);
      await page.reload({ waitUntil: 'domcontentloaded' });
    }
    await shot(page, 'b12-owner-after-dana-msg-390');
    const empty = /Nothing new/.test(ownerNotes);
    record('B12', {
      single: empty ? 'FAIL' : 'PASS',
      evidence: { ownerNotes: ownerNotes.slice(0, 400), empty, previousOwnerWasEmpty: true },
      shots: ['b12-owner-notifications-390', 'b12-dana-notifications-390', 'b12-owner-after-dana-msg-390'],
    });
  });

  await step('coowner-accept', async () => {
    const coCtx = await session(accounts.coowner);
    if (coToken) {
      await gotoHash(coCtx.page, `/invite/${coToken}`);
      await coCtx.page.waitForTimeout(1500);
      await shot(coCtx.page, 'coowner-invite-390');
      const accept = coCtx.page.getByRole('button', { name: /Accept|Join|Open/i });
      if (await accept.count()) await accept.first().click();
      await coCtx.page.waitForTimeout(2200);
    }
    const homeBtn = coCtx.page.getByRole('button', { name: /77 HB Test Lane/ });
    if (await homeBtn.count()) await homeBtn.first().click();
    await coCtx.page.waitForTimeout(1500);
    const home = await visibleText(coCtx.page);
    await shot(coCtx.page, 'coowner-home-390');
    record('coowner-accept', { home: home.slice(0, 450), url: coCtx.page.url(), coToken, joined: /77 HB Test Lane/.test(home) && !/invite has ended/i.test(home) });
    await coCtx.context.close();
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  console.log('remaining-single done');
} catch (error) {
  console.error(error);
  record('remaining-single-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
