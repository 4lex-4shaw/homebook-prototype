import {
  launch, newPhone, gotoHash, openInboxThread, shot, visibleText, signInPassword, creds, record,
} from './helpers.mjs';

process.env.HB_BASE = 'http://127.0.0.1:4174/homebook-prototype/';
const BASE = process.env.HB_BASE;
const accounts = creds();

async function gotoMain(page, hash = '/') {
  const clean = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  await page.goto(`${BASE}${clean}`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
}

const browser = await launch('chromium');
try {
  const owner = await newPhone(browser, 390);
  const dana = await newPhone(browser, 390);
  owner.page.on('dialog', (d) => d.accept().catch(() => {}));
  dana.page.on('dialog', (d) => d.accept().catch(() => {}));

  await gotoMain(owner.page, '/');
  if (await owner.page.getByRole('button', { name: 'Sign in' }).count()) await owner.page.getByRole('button', { name: 'Sign in' }).click();
  await owner.page.getByRole('button', { name: 'Use a password' }).click();
  await owner.page.locator('input[type="email"]').fill(accounts.owner);
  await owner.page.locator('input[type="password"]').fill(accounts.password);
  await owner.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await owner.page.waitForTimeout(1800);
  const home = owner.page.getByRole('button', { name: /77 HB Test Lane/ });
  if (await home.count()) await home.first().click();
  await owner.page.waitForTimeout(1400);
  const ownerHome = await visibleText(owner.page);
  await shot(owner.page, 'main-owner-home-390');

  await gotoMain(dana.page, '/');
  if (await dana.page.getByRole('button', { name: 'Sign in' }).count()) await dana.page.getByRole('button', { name: 'Sign in' }).click();
  await dana.page.getByRole('button', { name: 'Use a password' }).click();
  await dana.page.locator('input[type="email"]').fill(accounts.dana);
  await dana.page.locator('input[type="password"]').fill(accounts.password);
  await dana.page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await dana.page.waitForTimeout(1800);
  const danaHomeBtn = dana.page.getByRole('button', { name: /77 HB Test Lane/ });
  if (await danaHomeBtn.count()) await danaHomeBtn.first().click();
  await dana.page.waitForTimeout(1400);
  await shot(dana.page, 'main-dana-home-390');

  await gotoMain(owner.page, '/messages');
  const ownerRow = owner.page.locator('a.v3-inbox-row, a.card-link').filter({ hasText: /Dana/ }).first();
  if (await ownerRow.count()) await ownerRow.click();
  await owner.page.waitForTimeout(800);
  const box = owner.page.locator('textarea, input[placeholder*="Message"], input[placeholder*="dictate"], input[placeholder*="Type"]').last();
  await box.fill('HB207 main regression ping');
  await owner.page.getByRole('button', { name: /Send/i }).click();
  await owner.page.waitForTimeout(1500);
  const ownerThread = await visibleText(owner.page);
  await shot(owner.page, 'main-owner-chat-390');

  await gotoMain(dana.page, '/messages');
  const danaRow = dana.page.locator('a.v3-inbox-row, a.card-link').first();
  if (await danaRow.count()) await danaRow.click();
  await dana.page.waitForTimeout(1500);
  let danaThread = await visibleText(dana.page);
  for (let i = 0; i < 8; i++) {
    danaThread = await visibleText(dana.page);
    if (/HB207 main regression ping/.test(danaThread)) break;
    await dana.page.waitForTimeout(1000);
  }
  await shot(dana.page, 'main-dana-chat-390');

  const hrefs = await dana.page.locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href') || ''));
  const yes = hrefs.find((h) => h.includes('/yes/'));
  let confirmText = '';
  if (yes) {
    await gotoMain(dana.page, yes.replace('#', ''));
    await dana.page.waitForTimeout(1000);
    confirmText = await visibleText(dana.page);
    await shot(dana.page, 'main-confirm-preview-390');
  }

  const chatOk = /HB207 main regression ping/.test(ownerThread) && /HB207 main regression ping/.test(danaThread);
  const confirmOk = !yes || /Confirm|Booked|isn’t valid|no longer valid|changed or removed/.test(confirmText);
  record('main-regression', {
    single: chatOk ? 'PASS' : 'FAIL',
    evidence: {
      ownerHome: ownerHome.slice(0, 250),
      ownerThread: ownerThread.slice(-300),
      danaThread: danaThread.slice(-300),
      confirmText: confirmText.slice(0, 300),
      chatOk,
      confirmOk,
      yes,
    },
    shots: ['main-owner-home-390', 'main-dana-home-390', 'main-owner-chat-390', 'main-dana-chat-390', 'main-confirm-preview-390'],
  });
  await owner.context.close();
  await dana.context.close();
  console.log('main-regression done');
} catch (error) {
  console.error(error);
  record('main-regression', { single: 'FAIL', error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
