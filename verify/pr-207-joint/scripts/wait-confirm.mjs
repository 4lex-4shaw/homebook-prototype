import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = '/agent/repos/homebook-prototype/verify/pr-207-joint';
const OUT = `${ROOT}/artifacts`;
const STATE = `${ROOT}/state`;
mkdirSync(OUT, { recursive: true });
mkdirSync(STATE, { recursive: true });

const role = process.env.HB_ROLE || 'owner';
const email = process.env.HB_EMAIL;
const fullName = process.env.HB_NAME || 'HB Joint Owner';
const asProvider = process.env.HB_PROVIDER === '1';
if (!email) throw new Error('HB_EMAIL required');

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  permissions: ['camera', 'microphone'],
});
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Create new account' }).click();
if (asProvider) {
  await page.getByRole('button', { name: /Service Provider/ }).click();
  await page.getByRole('button', { name: 'Continue as Provider →' }).click();
} else {
  await page.getByRole('button', { name: 'Continue as Homeowner →' }).click();
}
await page.locator('label.field').filter({ hasText: 'Full Name' }).locator('input').fill(fullName);
await page.locator('input[placeholder="you@email.com"]').fill(email);

// B4 retest: fill sample code 482916 then submit. First submit sends the link.
for (const [i, d] of ['4', '8', '2', '9', '1', '6'].entries()) {
  await page.getByLabel(`Digit ${i + 1}`).fill(d);
}
await page.screenshot({ path: `${OUT}/${role}-b4-before-verify.png`, fullPage: true });
await page.getByRole('button', { name: 'Verify & Continue' }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/${role}-after-send.png`, fullPage: true });
const afterSend = await page.locator('body').innerText();

// Second tap: code already filled, this is the actual verify attempt.
await page.getByRole('button', { name: 'Verify & Continue' }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/${role}-b4-second-verify.png`, fullPage: true });
const afterSecond = await page.locator('body').innerText();

writeFileSync(
  `${STATE}/${role}-pending.json`,
  JSON.stringify({ email, afterSend, afterSecond, url: page.url() }, null, 2),
);
writeFileSync(`${STATE}/${role}-ready-for-link`, '1');
console.log(`WAITING_FOR_LINK ${email}`);

const linkFile = `${STATE}/${role}-confirm-url.txt`;
const started = Date.now();
while (!existsSync(linkFile) && Date.now() - started < 180000) {
  await new Promise((r) => setTimeout(r, 1000));
}
if (!existsSync(linkFile)) {
  console.error('NO_LINK');
  await context.storageState({ path: `${STATE}/${role}-unsigned.json` });
  await browser.close();
  process.exit(2);
}
const confirmUrl = readFileSync(linkFile, 'utf8').trim();
const localRedirect = confirmUrl.replace(
  'redirect_to=https://4lex-4shaw.github.io/homebook-prototype/',
  'redirect_to=' + encodeURIComponent(BASE),
);
console.log('OPENING', localRedirect.slice(0, 120));
await page.goto(localRedirect, { waitUntil: 'networkidle', timeout: 60000 }).catch(async (err) => {
  console.error('goto failed', err.message);
});
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/${role}-after-confirm.png`, fullPage: true });
const afterConfirm = { url: page.url(), text: await page.locator('body').innerText() };
writeFileSync(`${STATE}/${role}-after-confirm.json`, JSON.stringify(afterConfirm, null, 2));
await context.storageState({ path: `${STATE}/${role}.json` });
console.log(JSON.stringify({ url: afterConfirm.url, text: afterConfirm.text.slice(0, 600) }, null, 2));
await browser.close();
