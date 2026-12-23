import { chromium, webkit } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const creds = JSON.parse(readFileSync('/tmp/hb-r1-phone/creds.json', 'utf8'));
const seed = JSON.parse(readFileSync('/tmp/hb-r1-phone/seed.json', 'utf8'));
const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = dirname(fileURLToPath(import.meta.url));
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const WIDTHS = [375, 390, 402, 430];
const HEIGHTS = { 375: 812, 390: 844, 402: 874, 430: 932 };

async function login(page, email) {
  await page.goto(BASE);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(BASE);
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Use a password' }).click();
  await page.locator('input[type="email"]').fill(email);
  await page.getByTestId('password-input').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2500);
}

async function boxOf(locator) {
  const count = await locator.count();
  const boxes = [];
  for (let i = 0; i < count; i += 1) {
    const box = await locator.nth(i).boundingBox();
    boxes.push(box);
  }
  return boxes;
}

const out = [];
for (const [name, launcher, scale] of [['chromium', chromium, 2], ['webkit', webkit, 3]]) {
  const browser = await launcher.launch({ headless: true });
  for (const width of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height: HEIGHTS[width] },
      userAgent: IPHONE_UA,
      deviceScaleFactor: scale,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto(BASE);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.goto(BASE);
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Use a password' }).click();
    await page.waitForTimeout(300);
    await page.addStyleTag({ content: 'html { padding: 59px 0 34px 0 !important; }' });
    const toggle = await page.getByTestId('password-toggle').boundingBox();
    const field = await page.locator('.password-field').boundingBox();
    mkdirSync(join(ROOT, 'screenshots', name, String(width)), { recursive: true });
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'signed-out-signin-password-fit.png') });
    await page.goto(`${BASE}#/reset-password`);
    await page.waitForTimeout(600);
    await page.addStyleTag({ content: 'html { padding: 59px 0 34px 0 !important; }' });
    const resetToggle = await page.getByTestId('password-toggle').boundingBox().catch(() => null);
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'signed-out-reset-password-fit.png') });

    await login(page, creds.owner);
    await page.goto(`${BASE}#/messages`);
    await page.waitForTimeout(900);
    await page.addStyleTag({ content: 'html { padding: 59px 0 34px 0 !important; }' });
    const times = await boxOf(page.locator('.v3-inbox-time'));
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'owner-inbox-fit.png') });
    await page.goto(`${BASE}#/people?tab=coowners`);
    await page.waitForTimeout(1200);
    await page.addStyleTag({ content: 'html { padding: 59px 0 34px 0 !important; }' });
    const remove = await boxOf(page.getByRole('button', { name: 'Remove', exact: true }));
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'owner-people-coowners-fit.png') });
    await page.goto(`${BASE}#/book/${seed.spId}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'owner-book-fit.png') });
    await page.goto(`${BASE}#/invoice/${seed.invoiceId}`);
    await page.waitForTimeout(700);
    const invoiceText = (await page.locator('body').innerText()).slice(0, 180);
    await page.goto(`${BASE}#/knowledge/${seed.noteId}`);
    await page.waitForTimeout(700);
    const noteText = (await page.locator('body').innerText()).slice(0, 180);
    await page.goto(`${BASE}#/invoice/${seed.invoiceId}/pay`);
    await page.waitForTimeout(600);
    const payText = (await page.locator('body').innerText()).slice(0, 180);
    await page.goto(`${BASE}#/invoice/${seed.invoiceId}/paid`);
    await page.waitForTimeout(600);
    const paidText = (await page.locator('body').innerText()).slice(0, 180);

    await login(page, creds.coowner);
    await page.goto(`${BASE}#/people?tab=coowners`);
    await page.waitForTimeout(1200);
    await page.addStyleTag({ content: 'html { padding: 59px 0 34px 0 !important; }' });
    const leave = await boxOf(page.getByRole('button', { name: 'Leave home', exact: true }));
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'coowner-people-coowners-fit.png') });
    await page.goto(`${BASE}#/messages`);
    await page.waitForTimeout(800);
    const coTimes = await boxOf(page.locator('.v3-inbox-time'));

    await login(page, creds.provider);
    await page.goto(`${BASE}#/messages`);
    await page.waitForTimeout(800);
    const pTimes = await boxOf(page.locator('.v3-inbox-time'));
    await page.goto(`${BASE}#/sp/schedule`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(ROOT, 'screenshots', name, String(width), 'provider-schedule-fit.png') });
    await page.goto(`${BASE}#/clock-out`);
    await page.waitForTimeout(700);
    const clockText = (await page.locator('body').innerText()).slice(0, 180);

    const fits = (box) => Boolean(box && box.x >= -1 && box.x + box.width <= width + 1);
    out.push({
      engine: name,
      width,
      passwordToggle: toggle,
      passwordToggleFits: fits(toggle),
      passwordField: field,
      resetToggle,
      resetToggleFits: resetToggle ? fits(resetToggle) : null,
      inboxTimes: times,
      inboxTimesFit: times.every(fits),
      remove,
      removeFits: remove.every(fits),
      leave,
      leaveFits: leave.every(fits),
      coInboxTimesFit: coTimes.every(fits),
      providerInboxTimesFit: pTimes.every(fits),
      invoiceText,
      noteText,
      payText,
      paidText,
      clockText,
    });
    await context.close();
  }
  await browser.close();
}
writeFileSync(join(ROOT, 'results', 'recheck.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.map((row) => ({
  engine: row.engine,
  width: row.width,
  passwordToggleFits: row.passwordToggleFits,
  passwordRight: row.passwordToggle ? row.passwordToggle.x + row.passwordToggle.width : null,
  resetToggleFits: row.resetToggleFits,
  inboxTimesFit: row.inboxTimesFit,
  inboxCount: row.inboxTimes.length,
  removeFits: row.removeFits,
  leaveFits: row.leaveFits,
  invoice: row.invoiceText.replace(/\s+/g, ' ').slice(0, 80),
  note: row.noteText.replace(/\s+/g, ' ').slice(0, 80),
  pay: row.payText.replace(/\s+/g, ' ').slice(0, 80),
  paid: row.paidText.replace(/\s+/g, ' ').slice(0, 80),
  clock: row.clockText.replace(/\s+/g, ' ').slice(0, 80),
})), null, 2));
