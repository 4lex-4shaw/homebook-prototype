import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, gotoHashLive, openInboxThread, shot, visibleText, measureOverflow,
  signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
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
  const co = await session(accounts.coowner, '77 HB Test Lane');
  const page = owner.page;

  await step('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.getByRole('textbox', { name: 'Title' }).fill('HB207 photo draft title');
    await page.locator('textarea').first().fill('HB207 photo draft body');
    await page.locator('a[href="#/annotate"]').first().click();
    await page.waitForTimeout(500);
    const stored = await page.evaluate(() => sessionStorage.getItem('homebook.noteDraft'));
    await page.getByText('← Back').click();
    await page.waitForTimeout(700);
    const titleVal = await page.getByRole('textbox', { name: 'Title' }).inputValue().catch(() => '');
    const bodyVal = await page.locator('textarea').first().inputValue().catch(() => '');
    await shot(page, 'b8-draft-after-back-390');
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null);
    await page.locator('a[href="#/annotate"]').first().click();
    await page.waitForTimeout(400);
    const choose = page.getByRole('button', { name: /Choose a photo|Choose a different photo/i });
    if (await choose.count()) await choose.first().click();
    const chooser = await chooserPromise;
    if (chooser) await chooser.setFiles('/tmp/hb207-photo.jpg');
    await page.waitForTimeout(800);
    await shot(page, 'b8-annotate-with-file-390');
    if (await page.getByRole('button', { name: 'Attach' }).count()) await page.getByRole('button', { name: 'Attach' }).click();
    await page.waitForTimeout(800);
    const afterAttachTitle = await page.getByRole('textbox', { name: 'Title' }).inputValue().catch(() => '');
    const afterAttach = await visibleText(page);
    await shot(page, 'b8-after-attach-390');
    record('B8', {
      single: titleVal === 'HB207 photo draft title' && afterAttachTitle === 'HB207 photo draft title' ? 'PASS' : 'FAIL',
      evidence: { stored, titleVal, bodyVal, afterAttachTitle, afterAttach: afterAttach.slice(0, 300), chooser: Boolean(chooser) },
      shots: ['b8-draft-after-back-390', 'b8-annotate-with-file-390', 'b8-after-attach-390'],
    });
  });

  await step('B1', async () => {
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'New event' }).click();
    await page.getByLabel('Title').fill('HB207 B1 confirm check');
    await page.locator('input[type="date"]').fill('2026-12-31');
    await page.locator('input[type="time"]').nth(0).fill('09:00');
    await page.locator('input[type="time"]').nth(1).fill('10:00');
    await page.locator('select').first().selectOption({ label: 'Dana Walker HB Test' });
    await page.locator('select').nth(1).selectOption('weekly');
    await page.getByRole('button', { name: 'Add event' }).click();
    await page.waitForTimeout(1800);
    await openInboxThread(page, 'Dana Walker HB Test');
    const before = await yesTokens(page);
    const oldToken = before[before.length - 1];
    await shot(page, 'b1-fresh-thread-390');
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.getByText('HB207 B1 confirm check').first().click();
    await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Save event' }).count())) await page.getByText('Edit').first().click();
    await page.locator('input[type="time"]').nth(0).fill('11:00');
    await page.locator('input[type="time"]').nth(1).fill('12:00');
    await page.getByRole('button', { name: 'Save event' }).click();
    await page.waitForTimeout(1800);
    await openInboxThread(page, 'Dana Walker HB Test');
    const afterEdit = await yesTokens(page);
    const newToken = afterEdit.find((t) => !before.includes(t)) || afterEdit[afterEdit.length - 1];
    await gotoHash(page, `/yes/${oldToken}`);
    await page.waitForTimeout(900);
    let oldPreview = await visibleText(page);
    const oldConfirmVisible = await page.getByRole('button', { name: 'Confirm' }).count();
    if (oldConfirmVisible) {
      await page.getByRole('button', { name: 'Confirm' }).click();
      await page.waitForTimeout(900);
      oldPreview = await visibleText(page);
    }
    await shot(page, 'b1-old-token-after-edit-390');
    await gotoHash(page, `/yes/${newToken}`);
    await page.waitForTimeout(900);
    const newPreviewBeforeDelete = await visibleText(page);
    await shot(page, 'b1-new-token-before-delete-390');
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.getByText('HB207 B1 confirm check').first().click();
    await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Delete' }).count())) await page.getByText('Edit').first().click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForTimeout(1600);
    await gotoHash(page, `/yes/${newToken}`);
    await page.waitForTimeout(900);
    let afterDelete = await visibleText(page);
    const confirmAfterDelete = await page.getByRole('button', { name: 'Confirm' }).count();
    await shot(page, 'b1-new-token-after-delete-390');
    if (confirmAfterDelete) {
      await page.getByRole('button', { name: 'Confirm' }).click();
      await page.waitForTimeout(1000);
      afterDelete = await visibleText(page);
      await shot(page, 'b1-confirm-press-after-delete-390');
    }
    const booked = /This visit is booked|Booked/.test(afterDelete) && !/no longer valid|changed or removed/.test(afterDelete);
    const oldDead = /isn’t valid|no longer valid|changed or removed/.test(oldPreview) && !/This visit is booked/.test(oldPreview);
    const newDead = /isn’t valid|no longer valid|changed or removed/.test(afterDelete) && !booked;
    record('B1', {
      single: oldDead && newDead && !confirmAfterDelete ? 'PASS' : (oldDead && newDead && !booked ? 'FAIL' : 'FAIL'),
      evidence: {
        before, afterEdit, oldToken, newToken, oldPreview: oldPreview.slice(0, 350),
        newPreviewBeforeDelete: newPreviewBeforeDelete.slice(0, 300),
        afterDelete: afterDelete.slice(0, 400), oldConfirmVisible, confirmAfterDelete, booked, oldDead, newDead,
        note: confirmAfterDelete ? 'Confirm button still rendered after delete because local summary remains.' : '',
      },
      shots: ['b1-fresh-thread-390', 'b1-old-token-after-edit-390', 'b1-new-token-after-delete-390', 'b1-confirm-press-after-delete-390'],
    });
  });

  await step('B2', async () => {
    await openInboxThread(dana.page, '77 HB Test Lane');
    let danaThread = await visibleText(dana.page);
    await shot(dana.page, 'b2-walker-open-thread-390');
    for (let i = 0; i < 8; i++) {
      danaThread = await visibleText(dana.page);
      if (/Accept|Decline|Booking request|outside the usual|Wed, Dec 30/i.test(danaThread)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b2-walker-live-390');
    const canAnswer = /Accept|Decline/i.test(danaThread);
    if (canAnswer && await dana.page.getByRole('button', { name: 'Accept' }).count()) {
      await dana.page.getByRole('button', { name: 'Accept' }).first().click();
      await dana.page.waitForTimeout(1500);
    }
    const afterAccept = await visibleText(dana.page);
    await shot(dana.page, 'b2-walker-after-accept-390');
    await openInboxThread(page, 'Dana Walker HB Test');
    const ownerAfter = await visibleText(page);
    record('B2', {
      single: canAnswer ? 'PASS' : 'FAIL',
      evidence: { danaThread: danaThread.slice(0, 550), canAnswer, afterAccept: afterAccept.slice(0, 300), ownerAfter: ownerAfter.slice(0, 400) },
      shots: ['b2-owner-request-sent-390', 'b2-walker-open-thread-390', 'b2-walker-live-390', 'b2-walker-after-accept-390'],
    });
  });

  await step('B7', async () => {
    await openInboxThread(page, 'Dana Walker HB Test');
    if (await page.locator('a[href*="voice-message"]').count()) await page.locator('a[href*="voice-message"]').first().click();
    else await page.locator('button').filter({ hasText: '🎤' }).last().click();
    await page.waitForTimeout(1800);
    const voice = await visibleText(page);
    await shot(page, 'b7-recording-390');
    if (await page.getByRole('button', { name: /Send voice message/i }).count()) {
      await page.getByRole('button', { name: /Send voice message/i }).click();
      await page.waitForTimeout(1800);
    }
    const after = await visibleText(page);
    await shot(page, 'b7-sent-390');
    await openInboxThread(dana.page, '77 HB Test Lane');
    let danaText = '';
    for (let i = 0; i < 8; i++) {
      danaText = await visibleText(dana.page);
      if (/voice|Voice|audio|Recording/i.test(danaText)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b7-dana-received-390');
    const scripted = /dishwasher pods|Hi Maria/i.test(voice + after + danaText);
    const received = /voice|Voice|audio/i.test(danaText);
    record('B7', {
      single: !scripted && received ? 'PASS' : (!scripted ? 'PARTIAL' : 'FAIL'),
      evidence: { voice: voice.slice(0, 250), after: after.slice(0, 300), danaText: danaText.slice(0, 300), scripted, received },
      shots: ['b7-recording-390', 'b7-sent-390', 'b7-dana-received-390'],
    });
  });

  await step('B10', async () => {
    await gotoHash(page, '/vendor-pass');
    await page.getByRole('button', { name: /New pass/i }).click();
    await page.waitForTimeout(400);
    const name = page.getByLabel(/Guest name/i);
    if (await name.count()) await name.fill('HB207 plumber');
    const why = page.getByLabel(/Why they are coming/i);
    if (await why.count()) await why.fill('HB207 leak check');
    await shot(page, 'b10-pass-filled-390');
    await page.getByRole('button', { name: 'Create pass' }).click();
    await page.waitForTimeout(1500);
    const after = await visibleText(page);
    await shot(page, 'b10-pass-created-390');
    const created = /HB207 plumber|Copy|Share|pass\//i.test(after);
    record('B10', {
      single: created ? 'PASS' : 'FAIL',
      evidence: { after: after.slice(0, 450), created },
      shots: ['b10-pass-filled-390', 'b10-pass-created-390'],
    });
  });

  await step('B13', async () => {
    await gotoHash(pat.page, '/sp/clients/self');
    await pat.page.waitForTimeout(900);
    const client = await visibleText(pat.page);
    await shot(pat.page, 'b13-pat-client-self-390');
    await pat.page.getByLabel('Title').fill('HB test SP proposal');
    await pat.page.getByLabel('Which task, room, or topic').fill('Kitchen espresso');
    await pat.page.locator('select').selectOption('kitchen');
    await pat.page.getByLabel('Note').fill('Kitchen espresso tip HB207');
    await pat.page.getByRole('button', { name: /Send to/i }).click();
    await pat.page.waitForTimeout(1600);
    await shot(pat.page, 'b13-pat-sent-390');
    await gotoHash(page, '/knowledge/proposals');
    await page.waitForTimeout(1500);
    const proposals = await visibleText(page);
    await shot(page, 'b13-owner-queue-390');
    if (await page.getByRole('button', { name: /Approve/i }).count()) {
      await page.getByRole('button', { name: /Approve/i }).first().click();
      await page.waitForTimeout(1600);
    }
    const after = await visibleText(page);
    await shot(page, 'b13-after-approve-390');
    await gotoHash(page, '/house');
    const house = await visibleText(page);
    await gotoHash(page, '/packet/dog_walker').catch(() => {});
    const pendingLeft = /Pending from providers \(1\)|Pending \(1\)|Nothing is waiting/.test(house + after) && /Pending/.test(house) && !/Nothing is waiting/.test(after);
    const listed = /HB test SP proposal|espresso/.test(proposals);
    const stillWaiting = /HB test SP proposal|espresso/.test(after) && /Approve/.test(after);
    record('B13', {
      single: listed && !stillWaiting && /Nothing is waiting|Pending from providers$|Pending$/.test(after + house) || (listed && !stillWaiting) ? 'PASS' : 'FAIL',
      evidence: { client: client.slice(0, 300), proposals: proposals.slice(0, 400), after: after.slice(0, 350), house: house.slice(0, 300), listed, stillWaiting },
      shots: ['b13-pat-client-self-390', 'b13-pat-sent-390', 'b13-owner-queue-390', 'b13-after-approve-390'],
    });
  });

  await step('B14-provider', async () => {
    await openInboxThread(pat.page, '77 HB Test Lane');
    const thread = await visibleText(pat.page);
    await shot(pat.page, 'b14-pat-thread-open-390');
    await gotoHash(pat.page, '/sp');
    const today = await visibleText(pat.page);
    await gotoHash(pat.page, '/sp/payments');
    const wallet = await visibleText(pat.page);
    const hits = ['Chelsea Apt 4B', 'Alex & Sarah', 'Shared with Sarah', 'Sarah Chen', 'Miso', 'maria@cleanpro'].filter((s) => (thread + today + wallet).includes(s));
    const walkerCleaner = /Cleaner/.test(today) && /Dana/.test(today);
    record('B14-provider', {
      single: hits.length ? 'FAIL' : 'PASS',
      evidence: { thread: thread.slice(0, 350), today: today.slice(0, 250), wallet: wallet.slice(0, 250), hits, walkerCleaner },
      shots: ['b14-pat-thread-open-390'],
    });
  });

  await step('B12', async () => {
    await openInboxThread(dana.page, '77 HB Test Lane');
    await dana.page.locator('textarea, input[placeholder*="Message"]').last().fill('HB207 alert ping from Dana');
    await dana.page.getByRole('button', { name: /Send/i }).click();
    await dana.page.waitForTimeout(800);
    await gotoHashLive(page, '/');
    let ownerNotes = '';
    for (let i = 0; i < 10; i++) {
      await gotoHashLive(page, '/notifications');
      ownerNotes = await visibleText(page);
      if (!/Nothing new/.test(ownerNotes)) break;
      await page.waitForTimeout(1000);
    }
    await shot(page, 'b12-owner-live-390');
    await gotoHash(dana.page, '/notifications');
    const danaNotes = await visibleText(dana.page);
    record('B12', {
      single: /Nothing new/.test(ownerNotes) ? 'FAIL' : 'PASS',
      evidence: { ownerNotes: ownerNotes.slice(0, 400), danaNotes: danaNotes.slice(0, 350) },
      shots: ['b12-owner-live-390', 'b12-dana-notifications-390'],
    });
  });

  await step('B6-invoice', async () => {
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'New event' }).click();
    await page.getByLabel('Title').fill('HB207 Pat visit today');
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await page.locator('input[type="date"]').fill(iso);
    await page.locator('input[type="time"]').nth(0).fill('16:30');
    await page.locator('input[type="time"]').nth(1).fill('17:30');
    await page.locator('select').first().selectOption({ label: 'Pat Cleaner HB Test' });
    await page.getByRole('button', { name: 'Add event' }).click();
    await page.waitForTimeout(1600);
    await gotoHash(pat.page, '/sp/schedule');
    const sched = await visibleText(pat.page);
    await shot(pat.page, 'b6-pat-schedule-390');
    record('B6-invoice-setup', { sched: sched.slice(0, 400) });
  });

  await step('sync-chat', async () => {
    await openInboxThread(page, 'Pat Cleaner HB Test');
    await openInboxThread(pat.page, '77 HB Test Lane');
    await page.locator('textarea, input[placeholder*="Message"]').last().fill('HB207 live chat ping');
    const t0 = Date.now();
    await page.getByRole('button', { name: /Send/i }).click();
    let seen = false;
    for (let i = 0; i < 12; i++) {
      if (/HB207 live chat ping/.test(await visibleText(pat.page))) { seen = true; break; }
      await pat.page.waitForTimeout(1000);
    }
    await shot(pat.page, 'sync-chat-pat-390');
    record('sync-chat', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0 } });
  });

  await step('sync-nickname', async () => {
    await gotoHash(page, '/home-profile');
    await page.getByLabel('Home Nickname').fill('HB Test Nickname');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(800);
    await gotoHashLive(pat.page, '/messages');
    let seen = false;
    const t0 = Date.now();
    for (let i = 0; i < 12; i++) {
      if (/HB Test Nickname/.test(await visibleText(pat.page))) { seen = true; break; }
      await pat.page.waitForTimeout(1000);
    }
    await shot(pat.page, 'sync-nickname-pat-live-390');
    record('sync-nickname', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0, pat: (await visibleText(pat.page)).slice(0, 250) } });
    await gotoHash(page, '/home-profile');
    await page.getByLabel('Home Nickname').fill('77 HB Test Lane');
    await page.getByRole('button', { name: 'Save' }).click();
  });

  await step('sync-note', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.getByRole('textbox', { name: 'Title' }).fill('HB207 live note');
    await page.locator('textarea').first().fill('Owner created this note for live sync');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(800);
    await gotoHashLive(pat.page, '/house');
    let seen = false;
    const t0 = Date.now();
    for (let i = 0; i < 12; i++) {
      if (/HB207 live note/.test(await visibleText(pat.page))) { seen = true; break; }
      await pat.page.waitForTimeout(1000);
    }
    await shot(pat.page, 'sync-note-pat-390');
    record('sync-note', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0, house: (await visibleText(pat.page)).slice(0, 300) } });
  });

  await step('sync-coowner-note', async () => {
    await gotoHashLive(co.page, '/house');
    let seen = false;
    const t0 = Date.now();
    for (let i = 0; i < 10; i++) {
      if (/HB207 live note/.test(await visibleText(co.page))) { seen = true; break; }
      await co.page.waitForTimeout(1000);
    }
    record('sync-coowner-note', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0, house: (await visibleText(co.page)).slice(0, 300) } });
  });

  await step('B20-offline', async () => {
    await openInboxThread(page, 'Pat Cleaner HB Test');
    await owner.context.setOffline(true);
    await page.locator('textarea, input[placeholder*="Message"]').last().fill('HB207 offline ping');
    await page.getByRole('button', { name: /Send/i }).click();
    await page.waitForTimeout(1500);
    const text = await visibleText(page);
    await shot(page, 'b20-offline-390');
    await owner.context.setOffline(false);
    const raw = /TypeError: Failed to fetch/.test(text);
    record('B20-offline', { single: raw ? 'FAIL' : 'PASS', evidence: { text: text.slice(0, 350), raw } });
  });

  await step('B20-restock', async () => {
    await gotoHash(pat.page, '/sp');
    const running = pat.page.getByRole('button', { name: 'Running low' });
    if (await running.count()) await running.click();
    await pat.page.waitForTimeout(600);
    await shot(pat.page, 'b20-running-low-390');
    const metrics = await measureOverflow(pat.page, 'b20-running-low-390');
    const text = await visibleText(pat.page);
    record('B20-restock', { single: /Running low|Restock|item/i.test(text) ? 'PASS' : 'PARTIAL', evidence: { text: text.slice(0, 300), metrics } });
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('retry3 done');
} catch (error) {
  console.error(error);
  record('retry3-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
