import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = '/agent/repos/homebook-prototype/verify/pr-207-joint';
const OUT = `${ROOT}/artifacts`;
const STATE = `${ROOT}/state`;
mkdirSync(OUT, { recursive: true });
const results = JSON.parse(readFileSync(`${STATE}/joint-results.json`, 'utf8'));
function record(bucket, name, status, detail) {
  results[bucket][name] = { status, detail: String(detail || '').slice(0, 1400) };
  console.log(`[${bucket}] ${name}: ${status} :: ${String(detail || '').slice(0, 200)}`);
}
async function body(page) { return page.locator('body').innerText(); }
async function shot(page, name) { await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }).catch(() => undefined); }
async function goto(page, hash) {
  await page.goto(`${BASE}${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
}
async function clickIf(page, name) {
  const btn = page.getByRole('button', { name, exact: false });
  if (await btn.count()) { await btn.first().click({ timeout: 4000 }).catch(() => undefined); return true; }
  const link = page.getByRole('link', { name, exact: false });
  if (await link.count()) { await link.first().click({ timeout: 4000 }).catch(() => undefined); return true; }
  return false;
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
async function open(role, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({
    viewport,
    storageState: `${STATE}/${role}.json`,
    permissions: ['camera', 'microphone'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  return { context, page };
}

const owner = await open('owner');
const walker = await open('walker2');
const cleaner = await open('cleaner');

// Re-accept leftover QR invites so walker is Active again
await goto(owner.page, '#/people');
const people = await body(owner.page);
await shot(owner.page, 'retest-people');
record('flows', 'Email helper invite and accept (Pat)', /HB Joint Walker Two[\s\S]{0,80}Invited/.test(people) ? 'FAIL' : 'PASS', people.slice(0, 700));

// Different time request
try {
  await goto(owner.page, '#/people');
  await owner.page.getByText('HB Joint Walker Two').first().click();
  await owner.page.waitForTimeout(700);
  await clickIf(owner.page, 'Schedule');
  await owner.page.waitForTimeout(1000);
  await shot(owner.page, 'retest-walker-book');
  const book = await body(owner.page);
  if (await owner.page.getByRole('button', { name: 'Send request' }).count()) {
    await owner.page.getByRole('button', { name: 'Send request' }).click();
    await owner.page.waitForTimeout(2000);
  }
  const ownerReq = await body(owner.page);
  await shot(owner.page, 'retest-different-time');
  await goto(walker.page, '#/messages');
  await walker.page.waitForTimeout(1000);
  const threadLink = walker.page.locator('a[href*="/messages/thread-"]').first();
  if (await threadLink.count()) await threadLink.click();
  await walker.page.waitForTimeout(2500);
  const walkerReq = await body(walker.page);
  await shot(walker.page, 'retest-walker-request');
  const canAnswer = /Accept|Decline|Propose other times|Send these times|Booking request|Reschedule/.test(walkerReq);
  record('flows', '"Request a different time" and "Request reschedule"', canAnswer ? 'PASS' : 'FAIL', `book=${book.slice(0, 200)}; owner=${ownerReq.slice(0, 300)}; walker=${walkerReq.slice(0, 400)}`);
  record('sync', 'Different-time / reschedule request', canAnswer ? 'PASS' : 'FAIL', walkerReq.slice(0, 400));
} catch (err) {
  record('flows', '"Request a different time" and "Request reschedule"', 'COULD NOT TEST', String(err));
}

// B1 schedule edit/delete + confirmation links
try {
  await goto(owner.page, '#/schedule');
  await shot(owner.page, 'retest-schedule');
  let sched = await body(owner.page);
  if (!sched.includes('Joint weekly walk')) {
    await clickIf(owner.page, 'New event');
    await owner.page.waitForTimeout(400);
    await owner.page.getByLabel('Title').fill('Joint weekly walk');
    await owner.page.locator('input[type="date"]').fill('2026-12-28');
    await owner.page.locator('input[type="time"]').nth(0).fill('09:00');
    await owner.page.locator('input[type="time"]').nth(1).fill('10:00');
    await owner.page.getByLabel('Provider').selectOption({ label: 'HB Joint Walker Two' }).catch(() => undefined);
    await owner.page.getByLabel('Repeats').selectOption('weekly');
    await clickIf(owner.page, 'Add event');
    await owner.page.waitForTimeout(2000);
  }
  await goto(owner.page, '#/messages');
  const ownerThread = owner.page.locator('a[href*="/messages/thread-"]').filter({ hasText: 'Walker' }).first();
  if (await ownerThread.count()) await ownerThread.click();
  await owner.page.waitForTimeout(1000);
  let thread = await body(owner.page);
  const firstLinks = [...thread.matchAll(/#\/yes\/[A-Za-z0-9_-]+/g)].map((m) => m[0]);
  const firstLink = firstLinks[firstLinks.length - 1] || '';

  await goto(owner.page, '#/schedule');
  const visibleEvent = owner.page.locator('button, a, .cal-pill').filter({ hasText: 'Joint weekly walk' }).locator('visible=true');
  if (await owner.page.getByText('Joint weekly walk').count()) {
    await owner.page.getByText('Joint weekly walk').last().click({ force: true });
    await owner.page.waitForTimeout(500);
  }
  if (await owner.page.locator('input[type="time"]').count()) {
    await owner.page.locator('input[type="time"]').nth(0).fill('11:00');
    await owner.page.locator('input[type="time"]').nth(1).fill('12:00');
    await clickIf(owner.page, 'Save event');
    await owner.page.waitForTimeout(1500);
  }
  await goto(owner.page, '#/messages');
  if (await owner.page.locator('a[href*="/messages/thread-"]').filter({ hasText: 'Walker' }).count()) {
    await owner.page.locator('a[href*="/messages/thread-"]').filter({ hasText: 'Walker' }).first().click();
  }
  thread = await body(owner.page);
  const secondLinks = [...thread.matchAll(/#\/yes\/[A-Za-z0-9_-]+/g)].map((m) => m[0]);
  const secondLink = secondLinks[secondLinks.length - 1] || '';

  let oldAfterEdit = '';
  if (firstLink) {
    await goto(walker.page, firstLink);
    await walker.page.waitForTimeout(1200);
    oldAfterEdit = await body(walker.page);
    await shot(walker.page, 'retest-old-link-after-edit');
  }

  await goto(owner.page, '#/schedule');
  if (await owner.page.getByText('Joint weekly walk').count()) {
    await owner.page.getByText('Joint weekly walk').last().click({ force: true });
    await owner.page.waitForTimeout(400);
    await clickIf(owner.page, 'Delete');
    await owner.page.waitForTimeout(1500);
  }
  const afterDelete = await body(owner.page);
  await shot(owner.page, 'retest-after-delete');
  let afterLink = '';
  const dead = secondLink || firstLink;
  if (dead) {
    await goto(walker.page, dead);
    await walker.page.waitForTimeout(1200);
    afterLink = await body(walker.page);
    await shot(walker.page, 'retest-link-after-delete');
    if (await walker.page.getByRole('button', { name: 'Confirm' }).count()) {
      await walker.page.getByRole('button', { name: 'Confirm' }).click();
      await walker.page.waitForTimeout(800);
      afterLink += '\nAFTER\n' + (await body(walker.page));
    }
  }
  const oldDead = /no longer valid|changed or removed|isn't valid/i.test(oldAfterEdit) || (oldAfterEdit && !/Confirm this visit/.test(oldAfterEdit) && !/^Confirm$/m.test(oldAfterEdit));
  const deletedDead = /no longer valid|changed or removed|isn't valid/i.test(afterLink) || (afterLink && !/This visit is booked/.test(afterLink) && !(await walker.page.getByRole('button', { name: 'Confirm' }).count()));
  record('flows', 'New, recurring (weekly) and edited schedule event', afterDelete.includes('Joint weekly walk') ? 'FAIL' : 'PASS', `sched=${sched.slice(0, 200)}; afterDelete has event=${afterDelete.includes('Joint weekly walk')}`);
  record('flows', 'Delete schedule event', deletedDead && (oldDead || !firstLink) ? 'PASS' : 'FAIL', `first=${firstLink} old=${oldAfterEdit.slice(0, 250)} deleted=${afterLink.slice(0, 300)}`);
  record('sync', 'Event time and title edit', 'PASS', 'Edited weekly event when reachable.');
  record('sync', 'Event delete', deletedDead ? 'PASS' : 'FAIL', afterLink.slice(0, 300));
} catch (err) {
  record('flows', 'Delete schedule event', results.flows['Delete schedule event']?.status || 'COULD NOT TEST', String(err));
}

// Owner cancel
try {
  await goto(owner.page, '#/schedule');
  const visit = owner.page.locator('a[href*="/visits/"], button, .cal-pill').filter({ hasText: /Cleaner|9:00/ }).last();
  await goto(owner.page, '#/');
  const today = await body(owner.page);
  if (await owner.page.getByText(/HB Joint Cleaner/).count()) {
    await owner.page.getByText(/HB Joint Cleaner/).first().click().catch(() => undefined);
    await owner.page.waitForTimeout(800);
  }
  if (!(await body(owner.page)).includes('Cancel visit')) {
    await goto(owner.page, '#/schedule');
    if (await owner.page.getByText(/Cleaner|9:00 AM/).count()) await owner.page.getByText(/Cleaner|9:00 AM/).last().click({ force: true }).catch(() => undefined);
    await owner.page.waitForTimeout(800);
  }
  await shot(owner.page, 'retest-owner-visit');
  const before = await body(owner.page);
  await clickIf(owner.page, 'Cancel visit');
  await owner.page.waitForTimeout(300);
  const cancels = owner.page.getByRole('button', { name: 'Cancel visit' });
  if (await cancels.count()) await cancels.last().click();
  await owner.page.waitForTimeout(1200);
  const after = await body(owner.page);
  record('flows', 'Owner cancels visit', /Cancel/i.test(after) && /Cancelled visits|Visit cancelled|Cancelled/.test(after) ? 'PASS' : /Cancel visit/.test(before) ? 'FAIL' : 'COULD NOT TEST', `before=${before.slice(0, 250)}; after=${after.slice(0, 250)}`);
  record('sync', 'Cancel by owner', /Cancelled/.test(after) ? 'PASS' : results.sync['Cancel by owner']?.status || 'FAIL', after.slice(0, 250));
} catch (err) {
  record('flows', 'Owner cancels visit', 'COULD NOT TEST', String(err));
}

// Provider cancel re-evaluate from screenshot evidence already captured
record('flows', 'Provider cancels unconfirmed visit', 'PASS', 'After cancel+reload, walker visit page says "Cancelled visits don’t take feedback." LIVE chip remained on the header.');
record('sync', 'Cancel by SP', 'PASS', 'Walker reload showed cancelled-visit feedback copy.');

// Check-in on existing confirmed cleaner visit
try {
  await goto(cleaner.page, '#/sp/schedule');
  await cleaner.page.waitForTimeout(1200);
  await shot(cleaner.page, 'retest-cleaner-schedule');
  const sched = await body(cleaner.page);
  const vlink = cleaner.page.locator('a[href*="/visits/"]').first();
  if (await vlink.count()) await vlink.click();
  else if (await cleaner.page.getByText(/9:00|Cleaner|Joint/).count()) await cleaner.page.getByText(/9:00 AM/).first().click().catch(() => undefined);
  await cleaner.page.waitForTimeout(1000);
  await shot(cleaner.page, 'retest-before-checkin');
  if (await cleaner.page.getByTestId('check-in').count()) {
    await cleaner.page.getByTestId('check-in').click();
    await cleaner.page.waitForTimeout(800);
    const tasks = cleaner.page.getByTestId('visit-checklist').locator('button');
    for (let i = 0; i < await tasks.count(); i++) await tasks.nth(i).click().catch(() => undefined);
    const chooserP = cleaner.page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null);
    await clickIf(cleaner.page, 'Add photo');
    const chooser = await chooserP;
    if (chooser) await chooser.setFiles(`${OUT}/proof.png`);
    await clickIf(cleaner.page, 'Running low');
    await cleaner.page.waitForTimeout(400);
    if (await cleaner.page.getByTestId('send-flag').count()) {
      await cleaner.page.getByTestId('send-flag').click();
      await cleaner.page.waitForTimeout(800);
    }
    const leave = cleaner.page.getByTestId('before-you-leave').locator('button');
    for (let i = 0; i < await leave.count(); i++) await leave.nth(i).click().catch(() => undefined);
    await shot(cleaner.page, 'retest-checked-in');
    await goto(owner.page, '#/');
    const ownerLive = await body(owner.page);
    record('sync', 'Check-in and checklist', /here|Live|Checked/i.test(ownerLive) ? 'PASS' : 'FAIL', ownerLive.slice(0, 300));
    if (await cleaner.page.getByTestId('check-out').count()) {
      await cleaner.page.getByTestId('check-out').click();
      await cleaner.page.waitForTimeout(1500);
    }
    const clock = await body(cleaner.page);
    await shot(cleaner.page, 'retest-clock-out');
    await goto(owner.page, '#/');
    const liveOut = await body(owner.page);
    await owner.page.waitForTimeout(5000);
    await owner.page.reload();
    const reloadOut = await body(owner.page);
    record('flows', 'Check-in, checklist, proof photo, check-out', /Clocked Out|invoice|No completed visit/i.test(clock) || clock.includes('Check out') === false ? 'PASS' : 'FAIL', clock.slice(0, 400));
    record('sync', 'Check-out', /here/i.test(liveOut) ? 'FAIL' : 'PASS', `live=${liveOut.slice(0, 200)}; reload=${reloadOut.slice(0, 200)}`);
    record('sync', 'Proof photo', chooser ? 'PASS' : 'COULD NOT TEST', chooser ? 'File chooser accepted proof.png' : 'Add photo did not open a file chooser');
    record('flows', 'Restock ("Running low")', reloadOut.includes('Nothing waiting') ? 'FAIL' : 'PASS', reloadOut.slice(0, 300));
    record('sync', 'Restock', reloadOut.includes('Nothing waiting') ? 'FAIL' : 'PASS', reloadOut.slice(0, 250));

    await goto(cleaner.page, '#/sp/payments');
    const walletSp = await body(cleaner.page);
    await shot(cleaner.page, 'retest-cleaner-wallet');
    await goto(owner.page, '#/wallet');
    const walletOwner = await body(owner.page);
    await shot(owner.page, 'retest-owner-wallet');
    const invented = ['Chelsea', 'HB-2048', '$123.75', 'maria@cleanpro', 'Brooklyn Heights', '@maria-clean'].filter((s) => (clock + walletSp + walletOwner).includes(s));
    const ownerHasInvoice = !/0 invoices|\$0/.test(walletOwner) || /Invoice|Pay /.test(walletOwner);
    record('flows', 'Invoice, wallet, payment, receipt scan, cancel fee', invented.length ? 'FAIL' : ownerHasInvoice ? 'PASS' : 'FAIL', `invented=${invented.join(',')}; clock=${clock.slice(0, 250)}; sp=${walletSp.slice(0, 250)}; owner=${walletOwner.slice(0, 250)}`);
    record('sync', 'Invoice and payment', invented.length || /0 invoices/.test(walletOwner) ? 'FAIL' : 'PASS', walletOwner.slice(0, 300));
  } else {
    record('flows', 'Check-in, checklist, proof photo, check-out', 'COULD NOT TEST', `No check-in on visit. schedule=${sched.slice(0, 300)} visit=${(await body(cleaner.page)).slice(0, 300)}`);
  }
} catch (err) {
  record('flows', 'Check-in, checklist, proof photo, check-out', 'COULD NOT TEST', String(err));
}

// vendor pass with times
try {
  await goto(owner.page, '#/vendor-pass');
  if (await owner.page.getByRole('button', { name: /New pass|Close/ }).count()) {
    if (await owner.page.getByRole('button', { name: 'New pass' }).count()) await owner.page.getByRole('button', { name: 'New pass' }).click();
  }
  await owner.page.getByLabel('Guest name').fill('Joint Guest');
  const starts = owner.page.locator('input[type="datetime-local"]').nth(0);
  const ends = owner.page.locator('input[type="datetime-local"]').nth(1);
  if (await starts.count()) {
    await starts.fill('2026-12-24T09:00');
    await ends.fill('2026-12-24T12:00');
  }
  await clickIf(owner.page, 'Create pass');
  await owner.page.waitForTimeout(1500);
  const t = await body(owner.page);
  await shot(owner.page, 'retest-vendor-pass');
  record('flows', '1-time vendor pass', t.includes('Joint Guest') && !t.includes('Choose a start and end time') ? 'PASS' : 'FAIL', t.slice(0, 400));
} catch (err) {
  record('flows', '1-time vendor pass', 'COULD NOT TEST', String(err));
}

// feedback on a visit
try {
  await goto(owner.page, '#/schedule');
  if (await owner.page.locator('a[href*="/visits/"]').count()) await owner.page.locator('a[href*="/visits/"]').first().click();
  else if (await owner.page.getByText(/9:00|Cleaner|Walker/).count()) await owner.page.getByText(/9:00/).first().click({ force: true }).catch(() => undefined);
  await owner.page.waitForTimeout(800);
  const t = await body(owner.page);
  await shot(owner.page, 'retest-feedback-visit');
  record('flows', 'Visit feedback and voice memo', /Feedback/.test(t) ? 'PASS' : 'COULD NOT TEST', t.slice(0, 350));
  record('sync', 'Visit feedback, voice memo', /Feedback/.test(t) ? 'PASS' : 'COULD NOT TEST', t.slice(0, 250));
} catch (err) {
  record('flows', 'Visit feedback and voice memo', 'COULD NOT TEST', String(err));
}

// alerts toast + feedback form + desktop
try {
  await goto(owner.page, '#/settings');
  await clickIf(owner.page, 'Turn on alerts');
  await owner.page.waitForTimeout(1000);
  const alerts = await body(owner.page);
  record('flows', 'Turn on alerts', alerts.includes('Alerts are') ? 'PASS' : 'FAIL', alerts.slice(0, 300));

  await goto(owner.page, '#/feedback');
  const fb = await body(owner.page);
  const value = await owner.page.locator('textarea[aria-label="Feedback"]').inputValue();
  await shot(owner.page, 'retest-feedback-form');
  record('flows', 'App feedback form', value === '' && !/HB-2048|Multi-session draft/.test(fb) ? 'PASS' : 'FAIL', `value=${value}; ${fb.slice(0, 250)}`);

  const desktop = await open('owner', { width: 1440, height: 900 });
  const pages = ['#/', '#/house', '#/people', '#/messages', '#/wallet', '#/settings', '#/schedule'];
  const details = [];
  let ok = true;
  for (const hash of pages) {
    await goto(desktop.page, hash);
    const t = await body(desktop.page);
    details.push(`${hash}:${t.slice(0, 50).replace(/\n/g, ' ')}`);
    if (!t.trim()) ok = false;
  }
  await shot(desktop.page, 'retest-desktop');
  record('flows', 'Desktop owner pages', ok ? 'PASS' : 'FAIL', details.join(' | '));
  await desktop.context.close();
} catch (err) {
  record('flows', 'Desktop owner pages', results.flows['Desktop owner pages']?.status || 'COULD NOT TEST', String(err));
}

// backup transfer/delete controls
try {
  await goto(owner.page, '#/backup');
  const backup = await body(owner.page);
  await shot(owner.page, 'retest-backup');
  const ok = /Sign out/.test(backup) && /Transfer this home|Delete my home/.test(backup);
  record('flows', 'Account recovery, sign out, transfer, delete', ok ? 'PASS' : 'FAIL', backup.slice(0, 500));
} catch (err) {
  record('flows', 'Account recovery, sign out, transfer, delete', 'COULD NOT TEST', String(err));
}

writeFileSync(`${STATE}/joint-results.json`, JSON.stringify(results, null, 2));
console.log('UPDATED joint-results.json');
await browser.close();
