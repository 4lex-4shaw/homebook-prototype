import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = '/agent/repos/homebook-prototype/verify/pr-207-joint';
const OUT = `${ROOT}/artifacts`;
const STATE = `${ROOT}/state`;
mkdirSync(OUT, { recursive: true });

const emails = {
  cleaner: readFileSync(`${STATE}/cleaner-email.txt`, 'utf8').trim(),
  walker2: readFileSync(`${STATE}/walker2-email.txt`, 'utf8').trim(),
  coowner: readFileSync(`${STATE}/coowner-email.txt`, 'utf8').trim(),
};

function localInvite(url) {
  const hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
  return `${BASE}${hash}`;
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});

const ownerCtx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  storageState: `${STATE}/owner.json`,
  permissions: ['camera', 'microphone'],
});
const owner = await ownerCtx.newPage();
const results = { invites: {}, accepts: {} };

async function inviteHelper(name, roleLabel, email) {
  await owner.goto(`${BASE}#/people?invite=1`, { waitUntil: 'networkidle' });
  await owner.waitForTimeout(1200);
  const sheet = owner.getByTestId('magic-invite-sheet');
  if (!(await sheet.count())) {
    await owner.getByRole('button', { name: '+ Invite' }).click();
    await owner.waitForTimeout(500);
  }
  await owner.getByLabel('Name').fill(name);
  await owner.getByLabel('Role').selectOption({ label: roleLabel });
  await owner.getByTestId('invite-channel-email').click();
  await owner.getByTestId('invite-contact-field').locator('input').fill(email);
  await owner.getByRole('button', { name: 'Send invite' }).click();
  await owner.waitForTimeout(4000);
  await shot(owner, `invite-${name.replace(/\s+/g, '-').toLowerCase()}`);
  const urlText = (await owner.getByTestId('invite-url-text').innerText().catch(() => '')) || '';
  const notice = await owner.locator('body').innerText();
  const done = owner.getByRole('button', { name: 'Done' });
  if (await done.count()) await done.click();
  return { urlText, notice: notice.slice(0, 1200) };
}

results.invites.cleaner = await inviteHelper('HB Joint Cleaner', 'Cleaner', emails.cleaner);
await owner.waitForTimeout(10000);
results.invites.walker2 = await inviteHelper('HB Joint Walker Two', 'Dog walker', emails.walker2);

await owner.goto(`${BASE}#/people?tab=coowners`, { waitUntil: 'networkidle' });
await owner.waitForTimeout(1500);
await owner.getByLabel('Co-owner name').fill('HB Joint Coowner');
const emailRadio = owner.getByTestId('invite-channel-email');
if (await emailRadio.count()) await emailRadio.click();
const contact = owner.getByTestId('invite-contact-field').locator('input');
if (await contact.count()) await contact.fill(emails.coowner);
else await owner.locator('input').nth(1).fill(emails.coowner);
await owner.getByRole('button', { name: 'Invite co-owner' }).click();
await owner.waitForTimeout(4000);
await shot(owner, 'invite-coowner');
results.invites.coowner = {
  urlText: (await owner.getByTestId('invite-url-text').innerText().catch(() => '')) || '',
  notice: (await owner.locator('body').innerText()).slice(0, 1500),
};

async function accept(role, inviteUrl) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    storageState: `${STATE}/${role}.json`,
  });
  const page = await ctx.newPage();
  const local = localInvite(inviteUrl);
  await page.goto(local, { waitUntil: 'networkidle' });
  await page.waitForTimeout(4000);
  await shot(page, `${role}-invite-open`);
  const openBtn = page.getByTestId('invite-open-packet');
  if (await openBtn.count()) {
    await openBtn.click();
    await page.waitForTimeout(4000);
  }
  await shot(page, `${role}-after-accept`);
  const text = await page.locator('body').innerText();
  await ctx.storageState({ path: `${STATE}/${role}.json` });
  await ctx.close();
  return { local, url: page.url(), text: text.slice(0, 1500) };
}

if (results.invites.cleaner.urlText) results.accepts.cleaner = await accept('cleaner', results.invites.cleaner.urlText);
if (results.invites.walker2.urlText) results.accepts.walker2 = await accept('walker2', results.invites.walker2.urlText);
if (results.invites.coowner.urlText) results.accepts.coowner = await accept('coowner', results.invites.coowner.urlText);

await owner.goto(`${BASE}#/people`, { waitUntil: 'networkidle' });
await owner.waitForTimeout(2500);
await shot(owner, 'owner-people-after-invites');
results.ownerPeople = (await owner.locator('body').innerText()).slice(0, 2000);
await owner.goto(`${BASE}#/people?tab=coowners`, { waitUntil: 'networkidle' });
await owner.waitForTimeout(2000);
await shot(owner, 'owner-coowners-after-accept');
results.ownerCoowners = (await owner.locator('body').innerText()).slice(0, 2000);

await ownerCtx.storageState({ path: `${STATE}/owner.json` });
writeFileSync(`${STATE}/invites.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
await browser.close();
