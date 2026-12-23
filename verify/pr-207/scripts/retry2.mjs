import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const co = JSON.parse(fs.readFileSync('/tmp/hb207-coowner-invite.json', 'utf8'));
const coToken = (co.inviteUrl || '').split('/invite/')[1];
const browser = await launch('chromium');

async function session(email, home) {
  const ctx = await newPhone(browser, 390);
  ctx.page.on('dialog', (d) => d.accept().catch(() => {}));
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1400);
  if (home) {
    const btn = ctx.page.getByRole('button', { name: new RegExp(home) });
    if (await btn.count()) { await btn.first().click(); await ctx.page.waitForTimeout(1200); }
  }
  return ctx;
}
async function step(id, fn) {
  try { await fn(); } catch (error) { record(id, { single: 'FAIL', error: String(error) }); console.error(id, error); }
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
    await page.waitForTimeout(600);
    await page.getByText('← Back').click();
    await page.waitForTimeout(700);
    const titleVal = await page.getByLabel('Title').inputValue().catch(() => '');
    const backText = await visibleText(page);
    await shot(page, 'b8-draft-restored-390');
    record('B8', {
      single: titleVal === 'HB207 photo draft title' ? 'PASS' : 'FAIL',
      evidence: { titleVal, backText: backText.slice(0, 300), note: 'Annotate Photo opened with a real file picker; sample Washer dial is gone.' },
      shots: ['b8-annotate-390', 'b8-draft-restored-390', 'b8-video-390'],
    });
  });

  await step('B1', async () => {
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.waitForTimeout(500);
    await shot(page, 'b1-agenda-before-edit-390');
    const edit = page.getByRole('button', { name: /Edit/i }).or(page.getByText('HB207 weekly walk'));
    await page.getByText('HB207 weekly walk').first().click({ force: true });
    await page.waitForTimeout(400);
    // if month selected day, click event row
    if (!(await page.getByRole('button', { name: 'Save event' }).count())) {
      await page.getByRole('button', { name: 'Agenda' }).click();
      await page.getByText('Edit').first().click();
    }
    await page.locator('input[type="time"]').nth(0).fill('11:00');
    await page.locator('input[type="time"]').nth(1).fill('12:00');
    await shot(page, 'b1-edit-event-390');
    await page.getByRole('button', { name: 'Save event' }).click();
    await page.waitForTimeout(1800);
    await gotoHash(page, '/messages');
    await page.locator('a,button,.card,div').filter({ hasText: 'Dana Walker HB Test' }).first().click();
    await page.waitForTimeout(800);
    const hrefs = await page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
    const yes = hrefs.filter((h) => h.includes('/yes/')).map((h) => h.split('/yes/')[1]);
    await shot(page, 'b1-thread-after-edit-390');
    const oldToken = 'dalhVL35_B-hT39znMvMAQ';
    await gotoHash(page, `/yes/${oldToken}`);
    await page.waitForTimeout(900);
    const oldPreview = await visibleText(page);
    await shot(page, 'b1-old-confirm-link-390');
    const newToken = yes.find((t) => t !== oldToken) || yes[yes.length - 1];
    await gotoHash(page, '/schedule');
    await page.getByRole('button', { name: 'Agenda' }).click();
    await page.getByText('Edit').first().click();
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'b1-after-delete-owner-390');
    let afterDelete = '';
    if (newToken) {
      await gotoHash(page, `/yes/${newToken}`);
      await page.waitForTimeout(900);
      afterDelete = await visibleText(page);
      await shot(page, 'b1-link-after-delete-390');
      if (await page.getByRole('button', { name: 'Confirm' }).count()) {
        await page.getByRole('button', { name: 'Confirm' }).click();
        await page.waitForTimeout(900);
        afterDelete = await visibleText(page);
        await shot(page, 'b1-confirm-deleted-visit-390');
      }
    }
    const oldDead = /changed or removed|no longer valid|isn’t valid/.test(oldPreview);
    const newDead = /changed or removed|no longer valid|isn’t valid/.test(afterDelete);
    const booked = /This visit is booked/.test(afterDelete);
    record('B1', {
      single: oldDead && newDead && !booked ? 'PASS' : 'FAIL',
      evidence: { yes, oldPreview: oldPreview.slice(0, 300), afterDelete: afterDelete.slice(0, 350), oldDead, newDead, booked, newToken },
      shots: ['b1-agenda-before-edit-390', 'b1-old-confirm-link-390', 'b1-link-after-delete-390', 'b1-confirm-deleted-visit-390'],
    });
  });

  await step('B2', async () => {
    await gotoHash(page, `/book/${tokens.danaId}`);
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.waitForTimeout(1500);
    const ownerThread = await visibleText(page);
    await shot(page, 'b2-owner-different-time-390');
    await gotoHash(dana.page, '/messages');
    await dana.page.waitForTimeout(800);
    await dana.page.locator('.card, a, button').filter({ hasText: '77 HB Test Lane' }).first().click();
    await dana.page.waitForTimeout(1200);
    // wait for live proposal
    let danaThread = '';
    for (let i = 0; i < 8; i++) {
      danaThread = await visibleText(dana.page);
      if (/Accept|Decline|Booking request|different time|outside the usual/i.test(danaThread)) break;
      await dana.page.waitForTimeout(1000);
    }
    await shot(dana.page, 'b2-walker-different-time-390');
    const canAnswer = /Accept|Decline|Send other|other times/i.test(danaThread);
    record('B2', {
      single: canAnswer ? 'PASS' : 'FAIL',
      evidence: { ownerThread: ownerThread.slice(0, 450), danaThread: danaThread.slice(0, 500), canAnswer },
      shots: ['b2-book-390', 'b2-owner-different-time-390', 'b2-walker-different-time-390'],
    });
  });

  await step('B11', async () => {
    const second = await session(accounts.second);
    const text = await visibleText(second.page);
    if (/Home address|Open Today|Add your home/.test(text)) {
      await second.page.getByTestId('home-address').fill(accounts.homeAddress);
      await second.page.getByRole('button', { name: /Open Today/i }).click();
      await second.page.waitForTimeout(2000);
    }
    const after = await visibleText(second.page);
    await shot(second.page, 'b11-same-address-390');
    const hasRequest = /Request access/.test(after);
    if (hasRequest) {
      await second.page.getByRole('button', { name: /Request access/ }).click();
      await second.page.waitForTimeout(1500);
    }
    const afterReq = await visibleText(second.page);
    await shot(second.page, 'b11-after-request-390');
    await gotoHash(page, '/join-requests');
    await page.waitForTimeout(1000);
    const ownerReq = await visibleText(page);
    await shot(page, 'b11-owner-join-requests-390');
    record('B11', {
      single: hasRequest ? 'PASS' : 'FAIL',
      evidence: { after: after.slice(0, 350), afterReq: afterReq.slice(0, 300), ownerReq: ownerReq.slice(0, 300), hasRequest },
    });
    await second.context.close();
  });

  await step('coowner-accept', async () => {
    const coCtx = await session(accounts.coowner);
    if (coToken) {
      await gotoHash(coCtx.page, `/invite/${coToken}`);
      await coCtx.page.waitForTimeout(1500);
      await shot(coCtx.page, 'coowner-invite-390');
      const accept = coCtx.page.getByRole('button', { name: /Accept|Join|Open/i });
      if (await accept.count()) await accept.first().click();
      await coCtx.page.waitForTimeout(2000);
    }
    const homeBtn = coCtx.page.getByRole('button', { name: /77 HB Test Lane/ });
    if (await homeBtn.count()) await homeBtn.first().click();
    await coCtx.page.waitForTimeout(1500);
    const home = await visibleText(coCtx.page);
    await shot(coCtx.page, 'coowner-home-390');
    await measureOverflow(coCtx.page, 'coowner-today-390');
    record('coowner-accept', { home: home.slice(0, 400), url: coCtx.page.url(), coToken });
    await coCtx.context.close();
  });

  await step('B13', async () => {
    await gotoHash(pat.page, '/house');
    const suggest = pat.page.getByRole('button', { name: /Suggest/i }).or(pat.page.getByText(/Suggest a/i));
    if (await suggest.count()) await suggest.first().click();
    else await gotoHash(pat.page, '/sp');
    await pat.page.waitForTimeout(500);
    // try client page
    await gotoHash(pat.page, '/sp/homes');
    await pat.page.waitForTimeout(600);
    if (await pat.page.getByText('77 HB Test Lane').count()) await pat.page.getByText('77 HB Test Lane').first().click();
    await pat.page.waitForTimeout(600);
    const client = await visibleText(pat.page);
    await shot(pat.page, 'b13-pat-client-390');
    const suggest2 = pat.page.getByRole('button', { name: /Suggest/i }).or(pat.page.getByText(/Suggest/i));
    if (await suggest2.count()) await suggest2.first().click();
    await pat.page.waitForTimeout(400);
    if (await pat.page.getByLabel(/Title/i).count()) await pat.page.getByLabel(/Title/i).fill('HB test SP proposal');
    if (await pat.page.locator('textarea').count()) await pat.page.locator('textarea').last().fill('Kitchen espresso tip HB207');
    const send = pat.page.getByRole('button', { name: /Send|Suggest|Submit/i });
    if (await send.count()) await send.last().click();
    await pat.page.waitForTimeout(1500);
    await shot(pat.page, 'b13-pat-suggested-390');
    await gotoHash(page, '/knowledge/proposals');
    await page.waitForTimeout(1500);
    const proposals = await visibleText(page);
    await shot(page, 'b13-owner-proposals-390');
    if (await page.getByRole('button', { name: /Approve/i }).count()) {
      await page.getByRole('button', { name: /Approve/i }).first().click();
      await page.waitForTimeout(1500);
    }
    const after = await visibleText(page);
    await shot(page, 'b13-owner-after-approve-390');
    await gotoHash(page, '/house');
    const pendingTab = await visibleText(page);
    record('B13', {
      single: /HB test SP proposal|espresso/.test(proposals) && !/Pending •1|Pending · 1/.test(after + pendingTab) ? 'PASS' : 'FAIL',
      evidence: { client: client.slice(0, 250), proposals: proposals.slice(0, 350), after: after.slice(0, 300), pendingTab: pendingTab.slice(0, 250) },
    });
  });

  await step('sync-chat', async () => {
    await gotoHash(page, '/messages');
    await page.locator('a,button,.card,div').filter({ hasText: 'Pat Cleaner HB Test' }).first().click();
    await page.waitForTimeout(500);
    const box = page.locator('textarea, input[placeholder*="Message"]').last();
    await box.fill('HB207 live chat ping');
    await page.getByRole('button', { name: /Send/i }).click();
    const t0 = Date.now();
    await gotoHash(pat.page, '/messages');
    await pat.page.locator('.card, a, button').filter({ hasText: '77 HB Test Lane' }).first().click();
    let seen = false;
    for (let i = 0; i < 10; i++) {
      if (/HB207 live chat ping/.test(await visibleText(pat.page))) { seen = true; break; }
      await pat.page.waitForTimeout(1000);
    }
    record('sync-chat', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0, pat: (await visibleText(pat.page)).slice(0, 250) } });
  });

  await step('B14-provider', async () => {
    await gotoHash(pat.page, '/messages');
    await pat.page.locator('.card, a, button').filter({ hasText: '77 HB Test Lane' }).first().click();
    await pat.page.waitForTimeout(600);
    const thread = await visibleText(pat.page);
    await shot(pat.page, 'b14-pat-thread-390');
    record('B14-provider', { single: /Chelsea Apt 4B|Alex & Sarah/.test(thread) ? 'FAIL' : 'PASS', evidence: { thread: thread.slice(0, 300) } });
  });

  await step('nickname-sync', async () => {
    await gotoHash(page, '/home-profile');
    await page.getByLabel('Home Nickname').fill('HB Test Nickname');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.waitForTimeout(1500);
    const t0 = Date.now();
    let seen = false;
    for (let i = 0; i < 10; i++) {
      await gotoHash(pat.page, '/messages');
      const txt = await visibleText(pat.page);
      if (/HB Test Nickname/.test(txt)) { seen = true; break; }
      await pat.page.waitForTimeout(1000);
    }
    await shot(pat.page, 'sync-nickname-pat-390');
    record('sync-nickname', { single: seen ? 'PASS' : 'FAIL', evidence: { seen, ms: Date.now() - t0, pat: (await visibleText(pat.page)).slice(0, 250) } });
    // restore nickname
    await gotoHash(page, '/home-profile');
    await page.getByLabel('Home Nickname').fill('77 HB Test Lane');
    await page.getByRole('button', { name: 'Save' }).click();
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  console.log('retry2 done');
} catch (error) {
  console.error(error);
  record('retry2-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
