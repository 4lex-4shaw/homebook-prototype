import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const SAMPLE = /Chelsea Apt 4B|Alex & Sarah|Shared with Sarah|Sarah Chen|Alex Chen|\(917\) 555-0148|Miso|maria-clean|HB-2048|Trader Joe|\$123\.75|Brooklyn Heights \(Maya\)|4 active client/;

const browser = await launch('chromium');
const { context, page } = await newPhone(browser, 390);

async function ensureOwner() {
  await signInPassword(page, accounts.owner, accounts.password);
  await page.waitForTimeout(2000);
  const text = await visibleText(page);
  if (/Open Today|Home address/.test(text)) {
    const field = page.getByTestId('home-address');
    if (await field.count()) {
      await field.fill(accounts.homeAddress);
      await page.getByRole('button', { name: /Open Today/i }).click();
      await page.waitForTimeout(2500);
    } else {
      const homeBtn = page.getByRole('button', { name: /77 HB Test Lane/ });
      if (await homeBtn.count()) await homeBtn.click();
      await page.waitForTimeout(2000);
    }
  }
}

async function check(id, fn) {
  try {
    await fn();
  } catch (error) {
    await shot(page, `${id}-error`).catch(() => {});
    record(id, { single: 'FAIL', error: String(error), text: await visibleText(page).catch(() => '') });
  }
}

try {
  await ensureOwner();
  await shot(page, 'owner-today-390');
  await measureOverflow(page, 'owner-today-390');

  await check('B9', async () => {
    await gotoHash(page, '/settings');
    const settings = await visibleText(page);
    await shot(page, 'b9-settings-390');
    await measureOverflow(page, 'owner-settings-390');
    const hasSignOut = /Sign out/.test(settings);
    const sampleSettings = SAMPLE.test(settings);
    await page.getByRole('link', { name: 'Account recovery' }).click();
    await page.waitForTimeout(800);
    const recovery = await visibleText(page);
    const url = page.url();
    await shot(page, 'b9-recovery-390');
    await measureOverflow(page, 'owner-recovery-390');
    const recoveryOk = /\/backup/.test(url) && /Sign out|transfer|Delete|recovery/i.test(recovery) && !/Account & Settings/.test(recovery);
    record('B9', {
      single: hasSignOut && recoveryOk && !sampleSettings ? 'PASS' : 'FAIL',
      evidence: { settings: settings.slice(0, 400), hasSignOut, sampleSettings, recovery: recovery.slice(0, 400), url, recoveryOk },
      shots: ['b9-settings-390', 'b9-recovery-390'],
    });
  });

  await check('B16', async () => {
    await gotoHash(page, '/feedback');
    const feedback = await visibleText(page);
    const box = await page.getByLabel('Feedback').inputValue().catch(() => '');
    await shot(page, 'b16-feedback-signedin-390');
    const sample = /Multi-session draft invoices|HB-2048|Invoicing/.test(feedback + box);
    record('B16', {
      single: !sample && box === '' && /What should we know/.test(feedback) ? 'PASS' : 'FAIL',
      evidence: { feedback: feedback.slice(0, 400), box, sample },
      shots: ['b16-feedback-page-390', 'b16-feedback-signedin-390'],
    });
  });

  await check('B14', async () => {
    const screens = [
      ['/', 'b14-today'],
      ['/house', 'b14-house'],
      ['/people', 'b14-people'],
      ['/settings', 'b14-settings'],
      ['/home-profile', 'b14-home-profile'],
      ['/household', 'b14-household'],
      ['/wallet', 'b14-wallet'],
      ['/messages', 'b14-inbox'],
      ['/profile', 'b14-profile'],
      ['/notifications', 'b14-notifications'],
    ];
    const hits = [];
    for (const [route, name] of screens) {
      await gotoHash(page, route);
      const text = await visibleText(page);
      await shot(page, `${name}-390`);
      await measureOverflow(page, `${name}-390`);
      if (SAMPLE.test(text)) hits.push({ route, snippet: text.match(SAMPLE)?.[0], text: text.slice(0, 220) });
    }
    record('B14', {
      single: hits.length ? 'FAIL' : 'PASS',
      evidence: { hits },
      shots: screens.map(([, name]) => `${name}-390`),
    });
  });

  await check('B10', async () => {
    await gotoHash(page, '/invite-hub?role=pass');
    const hub = await visibleText(page);
    await shot(page, 'b10-invite-pass-390');
    await measureOverflow(page, 'invite-pass-390');
    await gotoHash(page, '/vendor-pass');
    const pass = await visibleText(page);
    await shot(page, 'b10-vendor-pass-390');
    const hasControl = /pass|vendor|1-time|one-time|Access/i.test(hub + pass) && !/no pass control/i.test(hub);
    record('B10', {
      single: hasControl && /Create|Add|Issue|New|Save|Open/i.test(pass + hub) ? 'PASS' : 'FAIL',
      evidence: { hub: hub.slice(0, 400), pass: pass.slice(0, 400) },
      shots: ['b10-invite-pass-390', 'b10-vendor-pass-390'],
    });
  });

  await check('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    await page.waitForTimeout(500);
    const title = page.getByLabel(/Title/i).or(page.locator('input').first());
    await title.fill('HB207 photo draft title');
    await shot(page, 'b8-new-note-390');
    await page.getByRole('link', { name: /Photo/ }).click();
    await page.waitForTimeout(600);
    const annotate = await visibleText(page);
    await shot(page, 'b8-annotate-390');
    const samplePhoto = /Washer Control Dial/.test(annotate);
    await gotoHash(page, '/knowledge/new');
    const restored = await visibleText(page);
    const titleKept = /HB207 photo draft title/.test(restored) || (await page.locator('input').first().inputValue().catch(() => '')) === 'HB207 photo draft title';
    await page.getByRole('link', { name: /Video/ }).click();
    await page.waitForTimeout(600);
    const video = await visibleText(page);
    await shot(page, 'b8-video-390');
    const sampleVideo = /sample walkthrough|Washer/.test(video);
    record('B8', {
      single: !samplePhoto && !sampleVideo && titleKept ? 'PASS' : 'FAIL',
      evidence: { annotate: annotate.slice(0, 300), restored: restored.slice(0, 250), titleKept, video: video.slice(0, 300), samplePhoto, sampleVideo },
      shots: ['b8-new-note-390', 'b8-annotate-390', 'b8-video-390'],
    });
  });

  await check('B18', async () => {
    await gotoHash(page, '/knowledge/new?once=1');
    const once = await visibleText(page);
    await shot(page, 'b18-onetime-empty-390');
    const fakePin = /Pin to Thursday/.test(once);
    const blocked = /no upcoming visit|Add a visit|Pin to this visit/i.test(once);
    record('B18', {
      single: !fakePin ? 'PASS' : 'FAIL',
      evidence: { once: once.slice(0, 400), fakePin, blocked },
      shots: ['b18-onetime-empty-390'],
    });
  });

  await check('add-providers', async () => {
    async function addProvider(name, trade, email, rate) {
      await gotoHash(page, '/providers/new');
      await page.getByLabel('Name').fill(name);
      await page.getByLabel('Trade').selectOption({ label: trade });
      await page.getByPlaceholder('(646) 555-0193').fill(email);
      await page.getByLabel('Rate').fill(String(rate));
      await shot(page, `add-${name.replace(/\s+/g, '-').toLowerCase()}-390`);
      await page.getByRole('button', { name: /Save & Show Invite QR/ }).click();
      await page.waitForTimeout(2500);
    }
    await addProvider('Pat Cleaner HB Test', 'Cleaner', accounts.pat, 33);
    const afterPat = await visibleText(page);
    await shot(page, 'b5-qr-pat-390');
    const qrText = afterPat;
    const fakeQr = /HB-HOME/.test(qrText) || /#\/invite["']?\s*$/.test(qrText);
    const hasToken = /CODE:\s*[A-Za-z0-9_-]{8,}/.test(qrText);
    record('B5', {
      single: hasToken && !/HB-HOME/.test(qrText) ? 'PASS' : 'FAIL',
      evidence: { qrText: qrText.slice(0, 400), hasToken, fakeQr },
      shots: ['b5-qr-pat-390', 'b5-scan-390'],
    });
    await addProvider('Dana Walker HB Test', 'Dog walker', accounts.dana, 30);
    await shot(page, 'add-dana-qr-390');
    await gotoHash(page, '/people');
    const people = await visibleText(page);
    await shot(page, 'b17-people-after-invite-390');
    record('add-providers', { people: people.slice(0, 400) });
  });

  await check('B20-coowner', async () => {
    await gotoHash(page, '/people?tab=coowners');
    await page.waitForTimeout(800);
    const hub = await visibleText(page);
    await shot(page, 'b20-coowner-hub-390');
    await page.getByLabel('Co-owner name').fill('Casey Coowner HB Test');
    const contact = page.getByLabel(/Email|Phone|Contact/i).or(page.locator('input').nth(1));
    await contact.first().fill(accounts.coowner);
    await page.getByRole('button', { name: /Send|Invite/i }).first().click();
    await page.waitForTimeout(2500);
    const after = await visibleText(page);
    await shot(page, 'b20-coowner-invited-390');
    await measureOverflow(page, 'coowner-invited-390');
    const letterStack = /C\nA\nS\nE\nY/.test(await page.locator('body').innerText());
    record('B20-coowner', {
      single: letterStack ? 'FAIL' : 'PASS',
      evidence: { hub: hub.slice(0, 250), after: after.slice(0, 400), letterStack },
      shots: ['b20-coowner-hub-390', 'b20-coowner-invited-390'],
    });
  });

  await check('owner-wallet-empty', async () => {
    await gotoHash(page, '/wallet');
    const wallet = await visibleText(page);
    await shot(page, 'b6-owner-wallet-390');
    record('B6-owner-wallet', {
      single: SAMPLE.test(wallet) ? 'FAIL' : 'PASS',
      evidence: { wallet: wallet.slice(0, 400) },
    });
  });
} catch (error) {
  console.error(error);
  record('owner-single-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
console.log('owner-single done');
