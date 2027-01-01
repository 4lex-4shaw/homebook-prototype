import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = '/agent/repos/homebook-prototype/verify/pr-207-joint';
const OUT = `${ROOT}/artifacts`;
const STATE = `${ROOT}/state`;
mkdirSync(OUT, { recursive: true });

const ADDRESS = '77 HB Joint Test, Apt 1, Brooklyn, NY 11201';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  storageState: `${STATE}/owner.json`,
});
const page = await context.newPage();
await page.goto(BASE, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/owner-before-add-home.png`, fullPage: true });
const before = await page.locator('body').innerText();

const address = page.getByTestId('home-address');
if (await address.count()) {
  await address.fill(ADDRESS);
} else {
  await page.getByLabel('Home address').fill(ADDRESS);
}
await page.getByRole('button', { name: 'Open Today' }).click();
await page.waitForTimeout(4000);
await page.screenshot({ path: `${OUT}/owner-today-after-add.png`, fullPage: true });
const after = await page.locator('body').innerText();
writeFileSync(
  `${STATE}/owner-home.json`,
  JSON.stringify({ address: ADDRESS, url: page.url(), before: before.slice(0, 800), after: after.slice(0, 1500) }, null, 2),
);
await context.storageState({ path: `${STATE}/owner.json` });
console.log(JSON.stringify({ url: page.url(), after: after.slice(0, 800) }, null, 2));
await browser.close();
