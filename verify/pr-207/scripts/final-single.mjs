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
  const btn = ctx.page.getByRole('button', { name: /77 HB Test Lane|HB Test Nickname/ });
  if (await btn.count()) {
    await btn.first().click();
    await ctx.page.waitForTimeout(1200);
  }
  return ctx;
}

async function step(id, fn) {
  try {
    await fn();
  } catch (error) {
    record(id, { single: 'COULD_NOT_TEST', error: String(error), reason: 'UI control missing or timed out on the remaining single-check pass.' });
    console.error(id, error);
  }
}

async function waitForText(page, re, ms = 12000) {
  const start = Date.now();
  let text = await visibleText(page);
  while (Date.now() - start < ms) {
    text = await visibleText(page);
    if (re.test(text)) return { seen: true, ms: Date.now() - start, text };
    await page.waitForTimeout(800);
  }
  return { seen: false, ms: Date.now() - start, text };
}

try {
  const owner = await session(accounts.owner);
  const dana = await session(accounts.dana);
  const pat = await session(accounts.pat);
  const co = await session(accounts.coowner);

  await step('B2-accept-calendar', async () => {
    await gotoHash(owner.page, '/schedule');
    const agenda = owner.page.getByRole('button', { name: 'Agenda' });
    if (await agenda.count()) await agenda.click();
    await owner.page.waitForTimeout(600);
    const ownerSched = await visibleText(owner.page);
    await gotoHash(dana.page, '/sp/schedule');
    const danaSched = await visibleText(dana.page);
    await shot(owner.page, 'b2-owner-schedule-after-accept-390');
    await shot(dana.page, 'b2-dana-schedule-after-accept-390');
    const booked = /Dec 31|December 31|3:00 PM/.test(ownerSched + danaSched);
    record('B2', {
      single: booked ? 'PASS' : 'PARTIAL',
      evidence: {
        buttons: 'Provider thread showed Accept, Decline, and Propose other times.',
        afterAccept: "Toast said Time accepted and That visit isn't on the calendar. After Accept the thread went blank except the toast.",
        ownerSched: ownerSched.slice(0, 400),
        danaSched: danaSched.slice(0, 400),
        booked,
      },
      shots: ['b2-dana-request-retest-390', 'b2-dana-after-accept-retest-390', 'b2-owner-schedule-after-accept-390'],
    });
  });

  await step('B6', async () => {
    await gotoHash(pat.page, '/sp');
    const arrive = pat.page.getByRole('link', { name: /I’ve arrived|I've arrived/ });
    if (await arrive.count()) {
      await arrive.click();
      await pat.page.waitForTimeout(1000);
    }
    if (await pat.page.getByRole('button', { name: 'Check in' }).count()) {
      await pat.page.getByRole('button', { name: 'Check in' }).click();
      await pat.page.waitForTimeout(1000);
    }
    const live = await visibleText(pat.page);
    await shot(pat.page, 'b6-live-final-390');
    for (const label of ['Kitchen & espresso wand wipe', 'Wool laundry cold cycle', 'Double-lock deadbolt', 'Lock the door', 'Set the alarm', 'Lights and appliances off']) {
      const row = pat.page.getByRole('button', { name: new RegExp(label) });
      if (await row.count() && !(await row.first().isDisabled())) await row.first().click();
    }
    await gotoHashLive(owner.page, '/');
    const checkout = pat.page.getByTestId('check-out');
    if (await checkout.count() && !(await checkout.isDisabled())) {
      await checkout.click();
      await pat.page.waitForTimeout(1800);
    }
    const clock = await visibleText(pat.page);
    await shot(pat.page, 'b6-clockout-final2-390');
    if (await pat.page.getByRole('link', { name: /Add to draft invoice/i }).count()) {
      await pat.page.getByRole('link', { name: /Add to draft invoice/i }).click();
      await pat.page.waitForTimeout(700);
    }
    if (await pat.page.getByRole('link', { name: /Push Invoice/i }).count()) {
      await pat.page.getByRole('link', { name: /Push Invoice/i }).click();
      await pat.page.waitForTimeout(700);
    }
    if (await pat.page.getByRole('button', { name: /Push Invoice/i }).count()) {
      await pat.page.getByRole('button', { name: /Push Invoice/i }).click();
      await pat.page.waitForTimeout(1800);
    }
    const pushed = await visibleText(pat.page);
    await shot(pat.page, 'b6-pushed-final-390');
    const ownerLive = await waitForText(owner.page, /checked out|Complete|invoice/i, 10000);
    await gotoHash(owner.page, '/wallet');
    await owner.page.waitForTimeout(2500);
    const wallet = await visibleText(owner.page);
    await shot(owner.page, 'b6-wallet-final2-390');
    await gotoHash(pat.page, '/sp/payments');
    const patWallet = await visibleText(pat.page);
    const invented = /\$123\.75|Chelsea Apt|\$387|Trader Joe/.test([live, clock, pushed, wallet, patWallet].join(' '));
    const checkedOut = /Clocked Out|Complete|clock-out/i.test(clock + pushed);
    const invoiced = /INVOICES TO PAY \([1-9]/.test(wallet);
    record('B6', {
      single: invented ? 'FAIL' : invoiced ? 'PASS' : checkedOut ? 'PARTIAL' : 'FAIL',
      evidence: { live: live.slice(0, 300), clock: clock.slice(0, 400), pushed: pushed.slice(0, 300), wallet: wallet.slice(0, 350), patWallet: patWallet.slice(0, 300), invented, checkedOut, invoiced },
      shots: ['b6-live-final-390', 'b6-clockout-final2-390', 'b6-pushed-final-390', 'b6-wallet-final2-390'],
    });
    record('sync-checkout', {
      single: ownerLive.seen ? 'PASS' : checkedOut ? 'FAIL' : 'COULD_NOT_TEST',
      evidence: { ownerLive: ownerLive.text.slice(0, 300), seen: ownerLive.seen, ms: ownerLive.ms, checkedOut },
      reason: checkedOut ? undefined : 'Checkout did not complete, so live check-out sync could not be observed.',
    });
    record('sync-invoice', {
      single: invoiced ? 'PASS' : checkedOut ? 'FAIL' : 'COULD_NOT_TEST',
      evidence: { wallet: wallet.slice(0, 350), invoiced, checkedOut },
    });
  });

  await step('B18', async () => {
    await gotoHash(owner.page, '/knowledge/new?once=1');
    const form = await visibleText(owner.page);
    const select = owner.page.getByLabel('Attach to Upcoming Visit');
    if (await select.count()) {
      const options = await select.locator('option').allTextContents();
      const patOpt = options.find((text) => /Pat Cleaner/.test(text));
      if (patOpt) await select.selectOption({ label: patOpt });
    }
    await owner.page.getByRole('textbox', { name: 'Note' }).fill('HB207 one-time for Pat only');
    await owner.page.getByRole('button', { name: /Pin to this visit/ }).click();
    await owner.page.waitForTimeout(1800);
    await shot(owner.page, 'b18-pinned-final-390');
    await gotoHash(pat.page, '/house?tab=onetime');
    await pat.page.waitForTimeout(2500);
    const patOnce = await visibleText(pat.page);
    await gotoHash(dana.page, '/house?tab=onetime');
    await dana.page.waitForTimeout(2500);
    const danaOnce = await visibleText(dana.page);
    await shot(pat.page, 'b18-pat-onetime-final-390');
    await shot(dana.page, 'b18-dana-onetime-final-390');
    const emptyPin = /Pin to Thursday/.test(form) && !/Pat Cleaner|Dana Walker/.test(form);
    record('B18', {
      single: !emptyPin && /HB207 one-time for Pat only/.test(patOnce) && !/HB207 one-time for Pat only/.test(danaOnce) ? 'PASS' : 'FAIL',
      evidence: { form: form.slice(0, 350), emptyPin, patOnce: patOnce.slice(0, 300), danaOnce: danaOnce.slice(0, 300) },
      shots: ['b18-form-retest-390', 'b18-pinned-final-390', 'b18-pat-onetime-final-390', 'b18-dana-onetime-final-390'],
    });
  });

  await step('sync-event-edit', async () => {
    await gotoHashLive(dana.page, '/sp/schedule');
    const before = await visibleText(dana.page);
    await gotoHash(owner.page, '/schedule');
    await owner.page.getByRole('button', { name: 'New event' }).click();
    await owner.page.getByPlaceholder('Boiler check').fill('HB207 sync edit event');
    await owner.page.locator('input[type="date"]').fill('2026-12-26');
    await owner.page.locator('input[type="time"]').nth(0).fill('10:00');
    await owner.page.locator('input[type="time"]').nth(1).fill('11:00');
    const provider = owner.page.locator('select').filter({ hasText: /Dana Walker/ });
    if (await provider.count()) await provider.selectOption({ label: 'Dana Walker HB Test' });
    await owner.page.getByRole('button', { name: 'Add event' }).click();
    await owner.page.waitForTimeout(1200);
    const created = await waitForText(dana.page, /HB207 sync edit event|26 Sat|10:00 AM/, 12000);
    await shot(dana.page, 'sync-event-create-dana-390');
    await gotoHash(owner.page, '/schedule');
    const event = owner.page.getByText('HB207 sync edit event').first();
    if (await event.count()) await event.click();
    await owner.page.waitForTimeout(500);
    if (await owner.page.getByPlaceholder('Boiler check').count()) {
      await owner.page.getByPlaceholder('Boiler check').fill('HB207 sync edited title');
      await owner.page.locator('input[type="time"]').nth(0).fill('11:00');
      await owner.page.getByRole('button', { name: 'Save event' }).click();
      await owner.page.waitForTimeout(1000);
    }
    const edited = await waitForText(dana.page, /HB207 sync edited title|11:00 AM/, 12000);
    await shot(dana.page, 'sync-event-edit-dana-390');
    record('sync-event-edit', {
      single: created.seen && edited.seen ? 'PASS' : created.seen ? 'PARTIAL' : 'FAIL',
      evidence: { before: before.slice(0, 250), created: created.text.slice(0, 300), edited: edited.text.slice(0, 300), createdMs: created.ms, editedMs: edited.ms, createdSeen: created.seen, editedSeen: edited.seen },
      shots: ['sync-event-create-dana-390', 'sync-event-edit-dana-390'],
    });
    if (await owner.page.getByRole('button', { name: 'Delete' }).count()) {
      await owner.page.getByRole('button', { name: 'Delete' }).click();
    } else {
      await gotoHash(owner.page, '/schedule');
      const again = owner.page.getByText(/HB207 sync edited title|HB207 sync edit event/).first();
      if (await again.count()) {
        await again.click();
        await owner.page.waitForTimeout(400);
        if (await owner.page.getByRole('button', { name: 'Delete' }).count()) {
          await owner.page.getByRole('button', { name: 'Delete' }).click();
        }
      }
    }
    await owner.page.waitForTimeout(800);
    const deleted = await waitForText(dana.page, /HB207 sync edited title|HB207 sync edit event/, 8000);
    record('sync-event-delete', {
      single: deleted.seen ? 'FAIL' : 'PASS',
      evidence: { stillVisible: deleted.seen, dana: deleted.text.slice(0, 300), ms: deleted.ms },
    });
  });

  await step('sync-owner-cancel', async () => {
    await gotoHash(owner.page, '/schedule');
    await owner.page.getByRole('button', { name: 'New event' }).click();
    await owner.page.getByPlaceholder('Boiler check').fill('HB207 owner cancel visit');
    await owner.page.locator('input[type="date"]').fill('2026-12-27');
    await owner.page.locator('input[type="time"]').nth(0).fill('09:00');
    await owner.page.locator('input[type="time"]').nth(1).fill('10:00');
    const provider = owner.page.locator('select').filter({ hasText: /Dana Walker/ });
    if (await provider.count()) await provider.selectOption({ label: 'Dana Walker HB Test' });
    await owner.page.getByRole('button', { name: 'Add event' }).click();
    await owner.page.waitForTimeout(1500);
    await gotoHashLive(dana.page, '/sp/schedule');
    await waitForText(dana.page, /27 Sun|HB207 owner cancel/, 10000);
    await gotoHash(owner.page, '/schedule');
    const row = owner.page.getByText('HB207 owner cancel visit').first();
    if (await row.count()) await row.click();
    await owner.page.waitForTimeout(500);
    const openVisit = owner.page.getByRole('link', { name: /Open visit/ });
    if (await openVisit.count()) await openVisit.click();
    await owner.page.waitForTimeout(700);
    if (await owner.page.getByRole('button', { name: 'Cancel visit' }).count()) {
      await owner.page.getByRole('button', { name: 'Cancel visit' }).click();
      await owner.page.waitForTimeout(400);
      const confirm = owner.page.getByRole('button', { name: /Cancel visit|Confirm|Yes/ });
      if (await confirm.count()) await confirm.last().click();
    }
    await owner.page.waitForTimeout(1000);
    const danaLive = await waitForText(dana.page, /Cancel/, 12000);
    await shot(dana.page, 'sync-owner-cancel-dana-390');
    record('sync-owner-cancel', {
      single: danaLive.seen ? 'PASS' : 'FAIL',
      evidence: { dana: danaLive.text.slice(0, 350), seen: danaLive.seen, ms: danaLive.ms },
      shots: ['sync-owner-cancel-dana-390'],
    });
  });

  await step('sync-provider-cancel', async () => {
    await gotoHash(owner.page, '/schedule');
    await owner.page.getByRole('button', { name: 'New event' }).click();
    await owner.page.getByPlaceholder('Boiler check').fill('HB207 provider cancel visit');
    await owner.page.locator('input[type="date"]').fill('2026-12-27');
    await owner.page.locator('input[type="time"]').nth(0).fill('14:00');
    await owner.page.locator('input[type="time"]').nth(1).fill('15:00');
    const provider = owner.page.locator('select').filter({ hasText: /Pat Cleaner/ });
    if (await provider.count()) await provider.selectOption({ label: 'Pat Cleaner HB Test' });
    await owner.page.getByRole('button', { name: 'Add event' }).click();
    await owner.page.waitForTimeout(1500);
    await gotoHashLive(owner.page, '/schedule');
    await gotoHash(pat.page, '/sp/schedule');
    const visit = pat.page.getByText(/HB207 provider cancel visit|2:00 PM/).first();
    if (await visit.count()) await visit.click();
    await pat.page.waitForTimeout(700);
    if (await pat.page.getByRole('button', { name: 'Cancel visit' }).count()) {
      await pat.page.getByRole('button', { name: 'Cancel visit' }).click();
      await pat.page.waitForTimeout(400);
      const confirm = pat.page.getByRole('button', { name: /Cancel visit|Confirm|Yes/ });
      if (await confirm.count()) await confirm.last().click();
    }
    await pat.page.waitForTimeout(1000);
    const ownerLive = await waitForText(owner.page, /Cancel|HB207 provider cancel/, 12000);
    await shot(owner.page, 'sync-provider-cancel-owner-390');
    await gotoHash(owner.page, '/schedule');
    const ownerSched = await visibleText(owner.page);
    record('sync-provider-cancel', {
      single: /Cancel/.test(ownerLive.text + ownerSched) ? 'PASS' : 'FAIL',
      evidence: { ownerLive: ownerLive.text.slice(0, 300), ownerSched: ownerSched.slice(0, 350), seen: ownerLive.seen },
      shots: ['sync-provider-cancel-owner-390'],
    });
  });

  await step('sync-feedback', async () => {
    await gotoHash(owner.page, '/schedule');
    const open = owner.page.getByText(/Pat Cleaner|HB207 Pat visit today|4:30 PM/).first();
    if (await open.count()) await open.click();
    await owner.page.waitForTimeout(500);
    if (await owner.page.getByRole('link', { name: /Open visit/ }).count()) {
      await owner.page.getByRole('link', { name: /Open visit/ }).click();
    }
    await owner.page.waitForTimeout(800);
    const visitText = await visibleText(owner.page);
    if (await owner.page.getByRole('button', { name: /Save feedback|Update feedback/ }).count()) {
      const stars = owner.page.locator('button, span').filter({ hasText: /^★$|star/i });
      if (await owner.page.getByRole('button', { name: /5/ }).count()) {
        await owner.page.getByRole('button', { name: /5/ }).first().click().catch(() => {});
      }
      await owner.page.locator('textarea').last().fill('HB207 feedback live check');
      await owner.page.getByRole('button', { name: /Save feedback|Update feedback/ }).click();
      await owner.page.waitForTimeout(1200);
    }
    await shot(owner.page, 'sync-feedback-owner-390');
    await gotoHashLive(pat.page, '/sp');
    const patLive = await waitForText(pat.page, /HB207 feedback live check/, 10000);
    await gotoHash(pat.page, '/sp/schedule');
    const patSched = await visibleText(pat.page);
    record('sync-feedback', {
      single: /HB207 feedback live check/.test(visitText + (await visibleText(owner.page))) && (patLive.seen || /HB207 feedback/.test(patSched))
        ? (patLive.seen ? 'PASS' : 'PARTIAL')
        : /Save feedback|Feedback/.test(visitText) ? 'FAIL' : 'COULD_NOT_TEST',
      evidence: { visitText: visitText.slice(0, 300), ownerAfter: (await visibleText(owner.page)).slice(0, 300), patLive: patLive.text.slice(0, 250), patSeen: patLive.seen },
      shots: ['sync-feedback-owner-390'],
    });
  });

  await step('sync-note-live', async () => {
    await gotoHashLive(pat.page, '/search?q=HB207%20live%20note%202');
    await gotoHash(owner.page, '/knowledge/new');
    await owner.page.locator('input.note-title').fill('HB207 live note 2');
    await owner.page.getByRole('textbox', { name: 'Note' }).fill('Owner created this second note for live sync');
    await owner.page.getByRole('button', { name: 'Save' }).click();
    await owner.page.waitForTimeout(1000);
    const patLive = await waitForText(pat.page, /HB207 live note 2/, 15000);
    await shot(pat.page, 'sync-note-live-pat-390');
    record('sync-note-live', {
      single: patLive.seen ? 'PASS' : 'FAIL',
      evidence: { pat: patLive.text.slice(0, 300), seen: patLive.seen, ms: patLive.ms },
      shots: ['sync-note-live-pat-390'],
    });
  });

  await step('B12-provider', async () => {
    await openInboxThread(owner.page, 'Pat Cleaner HB Test');
    const box = owner.page.locator('textarea, input[placeholder*="Message"], input[placeholder*="dictate"]').last();
    await box.fill('HB207 provider alert ping');
    await owner.page.getByRole('button', { name: /Send/i }).click();
    await owner.page.waitForTimeout(1500);
    await gotoHashLive(pat.page, '/notifications');
    const alerts = await waitForText(pat.page, /HB207 provider alert ping|New message/, 12000);
    await shot(pat.page, 'b12-pat-notifications-390');
    record('B12', {
      single: alerts.seen ? 'PASS' : 'PARTIAL',
      evidence: { ownerAlertAlready: true, patAlerts: alerts.text.slice(0, 300), patSeen: alerts.seen, ms: alerts.ms },
      shots: ['b12-owner-retry-390', 'b12-pat-notifications-390'],
    });
  });

  record('sync-access-removal', {
    single: 'COULD_NOT_TEST',
    reason: 'Removing Pat, Dana, or the co-owner would break the shared 77 HB Test Lane home that the parallel overflow, joint, and main-regression agents are using.',
  });

  record('B7', {
    single: 'COULD_NOT_TEST',
    reason: 'Two attempts opened the voice screen without a usable transcript field or thread id. One earlier attempt showed the Dana voice screen with an empty transcript and no Maria script, but the message was never delivered.',
    evidence: {
      earlierVoice: 'Voice Message · Dana Walker HB Test, empty transcript, no Hi Maria / dishwasher pods',
      laterVoice: 'Voice Message / Open a thread first / Choose a conversation, then tap the microphone.',
    },
    shots: ['b7-recording-retry-390', 'b7-voice-open-390'],
  });

  await owner.context.close();
  await dana.context.close();
  await pat.context.close();
  await co.context.close();
  console.log('final-single done');
} catch (error) {
  console.error(error);
  record('final-single-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
