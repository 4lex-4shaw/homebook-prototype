import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const browser = await launch('chromium');

async function session(email, home) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (dialog) => dialog.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1500);
  if (home) {
    const btn = ctx.page.getByRole('button', { name: new RegExp(home) });
    if (await btn.count()) {
      await btn.first().click();
      await ctx.page.waitForTimeout(1400);
    }
  }
  return ctx;
}

function linksFrom(text) {
  return [...text.matchAll(/#\/yes\/([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
}

async function step(id, fn) {
  try { await fn(); }
  catch (error) {
    record(id, { single: 'FAIL', error: String(error) });
    console.error('STEP', id, error);
  }
}

try {
  const owner = await session(accounts.owner, '77 HB Test Lane');
  const dana = await session(accounts.dana, '77 HB Test Lane');
  const pat = await session(accounts.pat, '77 HB Test Lane');
  const page = owner.page;

  await step('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.getByLabel('Title').fill('HB207 photo draft title');
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    await page.locator('a[href="#/annotate"]').click();
    const chooser = await chooserPromise;
    if (chooser) await chooser.setFiles('/tmp/hb207-photo.jpg');
    await page.waitForTimeout(800);
    const annotate = await visibleText(page);
    await shot(page, 'b8-annotate-390');
    await gotoHash(page, '/knowledge/new');
    const titleVal = await page.getByLabel('Title').inputValue().catch(() => '');
    record('B8', {
      single: /Annotate Photo|Choose a photo/.test(annotate) && !/Washer Control Dial/.test(annotate) && titleVal === 'HB207 photo draft title' ? 'PASS' : 'FAIL',
      evidence: { annotate: annotate.slice(0, 400), titleVal, chooser: Boolean(chooser) },
      shots: ['b8-annotate-390'],
    });
  });

  // B1 weekly event
  await step('B1', async () => {
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'New event' }).click();
    await page.getByLabel('Title').fill('HB207 weekly walk');
    await page.locator('input[type="date"]').fill('2026-12-28');
    await page.locator('input[type="time"]').nth(0).fill('09:00');
    await page.locator('input[type="time"]').nth(1).fill('10:00');
    await page.getByLabel('Provider').selectOption({ label: 'Dana Walker HB Test' });
    await page.getByLabel('Repeats').selectOption('weekly');
    await shot(page, 'b1-new-event-390');
    await page.getByRole('button', { name: 'Add event' }).click();
    await page.waitForTimeout(2000);
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(1000);
    let thread = await visibleText(page);
    await shot(page, 'b1-owner-thread-9am-390');
    const firstLinks = linksFrom(thread + (await page.content()));
    // also collect hrefs
    const hrefs1 = await page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    const token9 = firstLinks[0] || (hrefs1.find((h) => h.includes('/yes/')) || '').split('/yes/')[1];

    // edit to 11:00
    await gotoHash(page, '/schedule');
    await page.getByText('HB207 weekly walk').first().click();
    await page.waitForTimeout(500);
    await page.locator('input[type="time"]').nth(0).fill('11:00');
    await page.locator('input[type="time"]').nth(1).fill('12:00');
    await page.getByRole('button', { name: 'Save event' }).click();
    await page.waitForTimeout(2000);
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(800);
    thread = await visibleText(page);
    const hrefs2 = await page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    const tokensAfterEdit = [...new Set([...(linksFrom(thread)), ...hrefs2.filter((h) => h.includes('/yes/')).map((h) => h.split('/yes/')[1])])];
    await shot(page, 'b1-owner-thread-after-edit-390');

    // open old 9am link
    let oldPreview = '';
    if (token9) {
      await gotoHash(page, `/yes/${token9}`);
      await page.waitForTimeout(1000);
      oldPreview = await visibleText(page);
      await shot(page, 'b1-old-confirm-link-390');
    }

    // delete event
    await gotoHash(page, '/schedule');
    await page.getByText('HB207 weekly walk').first().click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForTimeout(1500);
    const token11 = tokensAfterEdit.find((t) => t && t !== token9) || tokensAfterEdit[0];
    let afterDelete = '';
    if (token11) {
      await gotoHash(page, `/yes/${token11}`);
      await page.waitForTimeout(1000);
      afterDelete = await visibleText(page);
      await shot(page, 'b1-link-after-delete-390');
      const confirmBtn = page.getByRole('button', { name: 'Confirm' });
      if (await confirmBtn.count()) {
        await confirmBtn.click();
        await page.waitForTimeout(1000);
      }
      await shot(page, 'b1-confirm-deleted-visit-390');
      afterDelete = await visibleText(page);
    }
    const oldDead = /no longer valid|isn’t valid|changed or removed|Booked/.test(oldPreview) && !/Confirm this visit/.test(oldPreview);
    const deletedDead = /no longer valid|isn’t valid|changed or removed/.test(afterDelete) && !/^Booked/.test(afterDelete);
    const bookedDeleted = /Booked\. This visit is booked|This visit is booked/.test(afterDelete);
    record('B1', {
      single: token9 && oldDead && !bookedDeleted && (deletedDead || /changed or removed|no longer valid|isn’t valid/.test(afterDelete)) ? 'PASS' : 'FAIL',
      evidence: { token9, tokensAfterEdit, oldPreview: oldPreview.slice(0, 300), afterDelete: afterDelete.slice(0, 400), oldDead, bookedDeleted },
      shots: ['b1-new-event-390', 'b1-owner-thread-9am-390', 'b1-old-confirm-link-390', 'b1-link-after-delete-390', 'b1-confirm-deleted-visit-390'],
    });
  });

  // B19 link visibility on owner bubble - from B1 thread screenshot/text
  await step('B19', async () => {
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(800);
    const thread = await visibleText(page);
    const hrefs = await page.locator('a').evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href'), text: a.textContent, color: getComputedStyle(a).color })));
    const yes = hrefs.filter((h) => (h.href || '').includes('/yes/') || /yes\//.test(h.text || ''));
    await shot(page, 'b19-owner-thread-links-390');
    record('B19', {
      single: yes.length && yes.some((h) => (h.text || '').includes('http') || (h.text || '').includes('#/yes') || (h.href || '').includes('/yes/')) ? 'PASS' : 'FAIL',
      evidence: { thread: thread.slice(0, 400), yes },
      shots: ['b19-owner-thread-links-390', 'b1-owner-thread-9am-390'],
    });
  });

  // B2 different time
  await step('B2', async () => {
    await gotoHash(page, `/book/${tokens.danaId || 'sp-danawalkerhb-my0bqyno'}`);
    await page.waitForTimeout(1000);
    const book = await visibleText(page);
    await shot(page, 'b2-book-390');
    const diff = page.getByRole('button', { name: /different time|Request a different time/i }).or(page.getByText('Request a different time'));
    if (await diff.count()) await diff.first().click();
    await page.waitForTimeout(1500);
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(1000);
    const ownerThread = await visibleText(page);
    await shot(page, 'b2-owner-different-time-390');
    await gotoHash(dana.page, '/messages');
    await dana.page.waitForTimeout(1000);
    const inbox = await visibleText(dana.page);
    const threadLink = dana.page.getByText(/77 HB|Owner|HB207|different/i).first();
    if (await dana.page.locator('a,button,.card').filter({ hasText: /77 HB Test Lane|Home/ }).count()) {
      await dana.page.locator('a,button,.card').filter({ hasText: /77 HB Test Lane|Home|Owner/ }).first().click().catch(() => {});
    } else if (await dana.page.getByText('Open chat').count()) {
      await dana.page.getByText('Open chat').click();
    } else {
      await gotoHash(dana.page, '/messages');
      await dana.page.locator('a').first().click().catch(() => {});
    }
    await dana.page.waitForTimeout(1500);
    const danaThread = await visibleText(dana.page);
    await shot(dana.page, 'b2-walker-different-time-390');
    const canAnswer = /Accept|Decline|other times|Send other/i.test(danaThread);
    record('B2', {
      single: canAnswer ? 'PASS' : 'FAIL',
      evidence: { book: book.slice(0, 300), ownerThread: ownerThread.slice(0, 400), inbox: inbox.slice(0, 250), danaThread: danaThread.slice(0, 500), canAnswer },
      shots: ['b2-book-390', 'b2-owner-different-time-390', 'b2-walker-different-time-390'],
    });
  });

  // Book a confirmable visit for later B3/B6
  await step('book-visit', async () => {
    await gotoHash(page, `/book/${tokens.danaId}`);
    await page.waitForTimeout(800);
    const slot = page.locator('button.slot, .slot, button').filter({ hasText: /AM|PM|:/ }).first();
    if (await slot.count()) await slot.click();
    await page.waitForTimeout(400);
    const ask = page.getByRole('button', { name: /Ask them to confirm|Confirm/i });
    if (await ask.count()) await ask.first().click();
    await page.waitForTimeout(1500);
    await shot(page, 'book-slot-390');
    record('book-visit', { text: (await visibleText(page)).slice(0, 300) });
  });

  // B3 provider cancel unconfirmed
  await step('B3', async () => {
    await gotoHash(dana.page, '/sp/schedule');
    await dana.page.waitForTimeout(1000);
    let sched = await visibleText(dana.page);
    await shot(dana.page, 'b3-dana-schedule-390');
    const visitLink = dana.page.locator('a').filter({ hasText: /Waiting|walk|visit|HB207|Clean|Dog/i }).first();
    if (await dana.page.getByText(/Waiting on confirmation|Confirm this visit/).count()) {
      await dana.page.getByText(/Waiting on confirmation|Confirm this visit/).first().click();
    } else if (await visitLink.count()) {
      await visitLink.click();
    } else {
      await gotoHash(dana.page, '/sp');
      await dana.page.waitForTimeout(800);
      const today = await visibleText(dana.page);
      sched += ' TODAY ' + today;
      const open = dana.page.getByRole('link', { name: /Open|Visit|Waiting/i });
      if (await open.count()) await open.first().click();
    }
    await dana.page.waitForTimeout(800);
    const visitPage = await visibleText(dana.page);
    await shot(dana.page, 'b3-dana-visit-390');
    const cancel = dana.page.getByRole('button', { name: 'Cancel visit' });
    if (await cancel.count()) {
      await cancel.click();
      await dana.page.waitForTimeout(400);
      await shot(dana.page, 'b3-cancel-sheet-390');
      const confirm = dana.page.getByRole('button', { name: 'Cancel visit' });
      if (await confirm.count()) await confirm.last().click();
      await dana.page.waitForTimeout(1500);
    }
    const after = await visibleText(dana.page);
    await shot(dana.page, 'b3-after-cancel-390');
    await dana.page.reload();
    await dana.page.waitForTimeout(1500);
    const reloaded = await visibleText(dana.page);
    await gotoHash(page, '/schedule');
    await page.waitForTimeout(1000);
    const ownerSched = await visibleText(page);
    const cancelled = /cancel/i.test(after + reloaded) && !/Waiting on confirmation/.test(reloaded);
    record('B3', {
      single: cancelled ? 'PASS' : 'FAIL',
      evidence: { sched: sched.slice(0, 300), visitPage: visitPage.slice(0, 400), after: after.slice(0, 300), reloaded: reloaded.slice(0, 300), ownerSched: ownerSched.slice(0, 300), cancelled },
      shots: ['b3-dana-schedule-390', 'b3-dana-visit-390', 'b3-cancel-sheet-390', 'b3-after-cancel-390'],
    });
  });

  // Chat + B7 voice + B15 save instruction
  await step('chat-sync', async () => {
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(600);
    const box = page.getByPlaceholder(/Message|Write/i).or(page.locator('textarea')).last();
    await box.fill('please do the kitchen first HB207');
    await page.getByRole('button', { name: /Send/i }).click();
    const t0 = Date.now();
    await gotoHash(dana.page, '/messages');
    await dana.page.waitForTimeout(500);
    if (await dana.page.getByText('77 HB Test Lane').count()) await dana.page.getByText('77 HB Test Lane').first().click();
    let seen = false;
    for (let i = 0; i < 12; i++) {
      const txt = await visibleText(dana.page);
      if (/please do the kitchen first HB207/.test(txt)) { seen = true; break; }
      await dana.page.waitForTimeout(1000);
    }
    const latency = Date.now() - t0;
    await shot(dana.page, 'sync-dana-chat-390');
    record('sync-chat', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, latency, dana: (await visibleText(dana.page)).slice(0, 300) } });
  });

  await step('B15', async () => {
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(600);
    const save = page.getByRole('button', { name: /Save instruction/i });
    if (await save.count()) await save.first().click();
    await page.waitForTimeout(500);
    const sheet = await visibleText(page);
    // pick Kitchen / Cleaner if present
    if (await page.getByText('Kitchen').count()) await page.getByText('Kitchen').first().click().catch(() => {});
    const saveBtn = page.getByRole('button', { name: /Save/i });
    if (await saveBtn.count()) await saveBtn.last().click().catch(() => {});
    await page.waitForTimeout(800);
    const after = await visibleText(page);
    await shot(page, 'b15-saved-instruction-390');
    const wrong = /Pets \(Dog Walkers\)|Also saved to Homebook › Pets/.test(after);
    record('B15', {
      single: !wrong && /Save instruction|saved/i.test(sheet + after) ? 'PASS' : (wrong ? 'FAIL' : 'FAIL'),
      evidence: { sheet: sheet.slice(0, 300), after: after.slice(0, 400), wrong },
    });
  });

  await step('B7', async () => {
    await gotoHash(page, '/messages');
    await page.getByText('Dana Walker HB Test').first().click();
    await page.waitForTimeout(500);
    await page.getByLabel('Voice message').click();
    await page.waitForTimeout(800);
    const voice = await visibleText(page);
    await shot(page, 'b7-voice-390');
    const scripted = /Hi Maria|dishwasher pods/.test(voice);
    record('B7', {
      single: !scripted && /voice|transcript|record/i.test(voice) ? 'PASS' : 'FAIL',
      evidence: { voice: voice.slice(0, 400), scripted },
    });
  });

  // B6 provider profile / wallet
  await step('B6', async () => {
    await gotoHash(pat.page, '/sp/profile');
    await pat.page.waitForTimeout(800);
    const profile = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-profile-390');
    await measureOverflow(pat.page, 'pat-profile-390');
    await gotoHash(pat.page, '/sp/payments');
    const wallet = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-wallet-390');
    await gotoHash(pat.page, '/receipt-scan');
    const receipt = await visibleText(pat.page);
    await shot(pat.page, 'b6-receipt-390');
    const invented = /Chelsea Apt 4B|\$387\.01|Brooklyn Heights \(Maya\)|maria-clean|Trader Joe|\$123\.75|4 active client|555-0182/.test(profile + wallet + receipt);
    record('B6', {
      single: invented ? 'FAIL' : 'PASS',
      evidence: { profile: profile.slice(0, 400), wallet: wallet.slice(0, 300), receipt: receipt.slice(0, 300), invented },
      shots: ['b6-pat-profile-390', 'b6-pat-wallet-390', 'b6-receipt-390', 'b6-owner-wallet-390'],
    });
  });

  await step('B12', async () => {
    await gotoHash(page, '/notifications');
    const ownerNotes = await visibleText(page);
    await shot(page, 'b12-owner-notifications-390');
    await gotoHash(dana.page, '/notifications');
    const danaNotes = await visibleText(dana.page);
    await shot(dana.page, 'b12-dana-notifications-390');
    const empty = /Nothing new/.test(ownerNotes) && /Nothing new/.test(danaNotes);
    record('B12', {
      single: empty ? 'FAIL' : 'PASS',
      evidence: { ownerNotes: ownerNotes.slice(0, 300), danaNotes: danaNotes.slice(0, 300), empty },
    });
  });

  await step('B14-provider', async () => {
    await gotoHash(pat.page, '/messages');
    await pat.page.waitForTimeout(800);
    if (await pat.page.getByText('77 HB Test Lane').count()) await pat.page.getByText('77 HB Test Lane').first().click();
    await pat.page.waitForTimeout(600);
    const thread = await visibleText(pat.page);
    await shot(pat.page, 'b14-pat-thread-390');
    const sample = /Chelsea Apt 4B|Alex & Sarah/.test(thread);
    record('B14-provider', { single: sample ? 'FAIL' : 'PASS', evidence: { thread: thread.slice(0, 350), sample } });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  console.log('booking done');
} catch (error) {
  console.error(error);
  record('booking-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
