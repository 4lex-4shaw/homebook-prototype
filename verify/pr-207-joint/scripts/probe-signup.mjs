import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const OUT = '/agent/repos/homebook-prototype/verify/pr-207-joint/artifacts';
mkdirSync(OUT, { recursive: true });

const email = process.env.HB_EMAIL || `alex.forshaw+hbj-owner-${Date.now()}@gmail.com`;

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  permissions: ['camera', 'microphone'],
});
const page = await context.newPage();
const log = [];
page.on('console', (msg) => log.push(`console:${msg.type()}:${msg.text()}`));
page.on('pageerror', (err) => log.push(`pageerror:${err.message}`));

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.screenshot({ path: `${OUT}/01-welcome.png`, fullPage: true });
const welcomeText = await page.locator('body').innerText();

await page.getByRole('button', { name: 'Create new account' }).click();
await page.screenshot({ path: `${OUT}/02-role.png`, fullPage: true });
await page.getByRole('button', { name: 'Continue as Homeowner →' }).click();
await page.screenshot({ path: `${OUT}/03-signup-empty.png`, fullPage: true });
const signupText = await page.locator('body').innerText();
const nameVal = await page.locator('input').nth(0).inputValue().catch(() => '');
const contactVal = await page.locator('input[placeholder="you@email.com"]').inputValue().catch(() => '');
const digits = [];
for (let i = 1; i <= 6; i++) {
  digits.push(await page.getByLabel(`Digit ${i}`).inputValue().catch(() => ''));
}

await page.getByRole('button', { name: 'Verify & Continue' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/04-signup-empty-submit.png`, fullPage: true });
const emptySubmit = await page.locator('body').innerText();

await page.locator('label.field').filter({ hasText: 'Full Name' }).locator('input').fill('HB Joint Owner');
await page.locator('input[placeholder="you@email.com"]').fill(email);
for (let i = 1; i <= 6; i++) {
  await page.getByLabel(`Digit ${i}`).fill(String(i === 6 ? 6 : i));
}
await page.getByRole('button', { name: 'Verify & Continue' }).click();
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/05-signup-sample-code.png`, fullPage: true });
const sampleCodeResult = await page.locator('body').innerText();

for (let i = 1; i <= 6; i++) {
  await page.getByLabel(`Digit ${i}`).fill('');
}
await page.getByRole('button', { name: 'Verify & Continue' }).click();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/06-signup-send-link.png`, fullPage: true });
const sendLinkResult = await page.locator('body').innerText();

writeFileSync(
  `${OUT}/probe-signup.json`,
  JSON.stringify(
    {
      email,
      welcomeHasCreate: welcomeText.includes('Create new account'),
      signupText,
      nameVal,
      contactVal,
      digits,
      emptySubmit,
      sampleCodeResult,
      sendLinkResult,
      url: page.url(),
      log,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ email, url: page.url(), sendLinkResult: sendLinkResult.slice(0, 800) }, null, 2));
await browser.close();
