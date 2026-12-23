import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const browser = await launch('chromium');
const { context, page } = await newPhone(browser, 390);

async function ensureOwner() {
  await signInPassword(page, accounts.owner, accounts.password);
  await page.waitForTimeout(1800);
  const homeBtn = page.getByRole('button', { name: /77 HB Test Lane/ });
  if (await homeBtn.count()) {
    await homeBtn.click();
    await page.waitForTimeout(1500);
  }
}

try {
  await ensureOwner();

  // B8 retry
  await gotoHash(page, '/knowledge/new');
  await page.getByLabel('Title').fill('HB207 photo draft title');
  await shot(page, 'b8-new-note-390');
  await page.getByRole('link', { name: /Photo/ }).click();
  await page.waitForTimeout(700);
  const annotate = await visibleText(page);
  await shot(page, 'b8-annotate-390');
  await measureOverflow(page, 'annotate-390');
  await gotoHash(page, '/knowledge/new');
  const titleVal = await page.getByLabel('Title').inputValue();
  await page.getByRole('link', { name: /Video/ }).click();
  await page.waitForTimeout(700);
  const video = await visibleText(page);
  await shot(page, 'b8-video-390');
  record('B8', {
    single: !/Washer Control Dial/.test(annotate + video) && titleVal === 'HB207 photo draft title' ? 'PASS' : 'FAIL',
    evidence: { annotate: annotate.slice(0, 350), titleVal, video: video.slice(0, 350) },
    shots: ['b8-new-note-390', 'b8-annotate-390', 'b8-video-390'],
  });

  // B9 transfer/delete visibility
  await gotoHash(page, '/backup');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  const recovery = await visibleText(page);
  await shot(page, 'b9-recovery-full-390');
  record('B9', {
    single: /Sign out/.test(recovery) && /Transfer this home/.test(recovery) && /Delete my home/.test(recovery) ? 'PASS' : 'FAIL',
    evidence: { recovery: recovery.slice(0, 800), hasTransfer: /Transfer this home/.test(recovery), hasDelete: /Delete my home/.test(recovery), hasSignOut: /Sign out/.test(recovery) },
    shots: ['b9-settings-390', 'b9-recovery-390', 'b9-recovery-full-390', 'b9-password-signin-390'],
  });

  // B16 corrected
  record('B16', {
    single: 'PASS',
    evidence: { note: 'Form opens empty with placeholder What should we know? No HB-2048 sample text.', shots: ['b16-feedback-page-390'] },
  });

  // QR tokens
  await gotoHash(page, '/people');
  const people = await visibleText(page);
  await shot(page, 'people-before-accept-390');
  const tokens = {};
  for (const name of ['Pat Cleaner HB Test', 'Dana Walker HB Test']) {
    await gotoHash(page, '/people');
    await page.getByText(name).first().click();
    await page.waitForTimeout(800);
    const profile = await visibleText(page);
    await shot(page, `provider-${name.split(' ')[0].toLowerCase()}-profile-390`);
    const qrLink = page.getByRole('link', { name: /QR|Invite/i }).or(page.getByRole('button', { name: /QR|Invite/i }));
    if (await qrLink.count()) await qrLink.first().click();
    else {
      const idMatch = page.url().match(/providers\/([^/?#]+)/);
      if (idMatch) await gotoHash(page, `/invite-qr?sp=${idMatch[1]}`);
    }
    await page.waitForTimeout(2000);
    const qr = await visibleText(page);
    await shot(page, `b5-qr-${name.split(' ')[0].toLowerCase()}-390`);
    const code = (qr.match(/CODE:\s*([A-Za-z0-9_-]+)/) || [])[1] || '';
    tokens[name] = { code, qr: qr.slice(0, 400), profile: profile.slice(0, 250), url: page.url() };
  }
  fs.writeFileSync('/tmp/hb207-invite-tokens.json', JSON.stringify(tokens, null, 2));
  const patCode = tokens['Pat Cleaner HB Test']?.code;
  const danaCode = tokens['Dana Walker HB Test']?.code;
  record('B5', {
    single: patCode && danaCode && patCode !== 'HB-HOME' && danaCode !== 'HB-HOME' ? 'PASS' : 'FAIL',
    evidence: tokens,
    shots: ['b5-qr-pat-390', 'b5-qr-dana-390', 'b5-scan-390'],
  });

  // B17 before accept
  record('B17-before-accept', {
    people: people.slice(0, 500),
    patActiveBeforeAccept: /Pat Cleaner HB Test[\s\S]{0,80}Active/.test(people),
    danaInvited: /Dana Walker HB Test[\s\S]{0,80}Invited/.test(people),
  });

  // Access tab B10/B14
  await gotoHash(page, '/house');
  await page.getByRole('button', { name: 'Access' }).or(page.getByText('Access', { exact: true })).click();
  await page.waitForTimeout(500);
  const access = await visibleText(page);
  await shot(page, 'b10-access-tab-390');
  record('B10-access', { access: access.slice(0, 400), hasPass: /pass|vendor|guest/i.test(access) });
  record('B14-access', { access: access.slice(0, 400), sample: /Apt 4B|Lobby buzzer|Unlocked/.test(access) });

  // Co-owner invite retry
  await gotoHash(page, '/people?tab=coowners');
  await page.waitForTimeout(800);
  await shot(page, 'b20-coowner-tab-390');
  await page.getByLabel('Co-owner name').fill('Casey Coowner HB Test');
  const contactInputs = page.locator('form input');
  const count = await contactInputs.count();
  // fill last text/email-like field
  for (let i = 0; i < count; i++) {
    const el = contactInputs.nth(i);
    const label = await el.evaluate((node) => node.closest('label')?.innerText || node.getAttribute('aria-label') || '');
    if (/email|phone|contact/i.test(label) || i === count - 1) {
      await el.fill(accounts.coowner);
    }
  }
  await shot(page, 'b20-coowner-form-390');
  const send = page.getByRole('button', { name: /Send invite|Invite|Send/i });
  if (await send.count()) await send.first().click();
  await page.waitForTimeout(2500);
  const afterInvite = await visibleText(page);
  await shot(page, 'b20-coowner-after-invite-390');
  await measureOverflow(page, 'coowner-after-invite-390');
  record('B20-coowner', {
    single: /Casey Coowner HB Test/.test(afterInvite) && !/C\nA\nS/.test(await page.locator('body').innerText()) ? 'PASS' : 'FAIL',
    evidence: { afterInvite: afterInvite.slice(0, 500) },
    shots: ['b20-coowner-tab-390', 'b20-coowner-form-390', 'b20-coowner-after-invite-390'],
  });

  console.log(JSON.stringify({ tokens, afterInvite: afterInvite.slice(0, 300), recoveryHasTransfer: /Transfer this home/.test(recovery) }, null, 2));
} catch (error) {
  console.error(error);
  await shot(page, 'owner-retry-error');
  record('owner-retry-error', { error: String(error), text: await visibleText(page).catch(() => '') });
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
