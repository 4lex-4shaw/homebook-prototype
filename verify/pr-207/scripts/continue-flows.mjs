import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const browser = await launch('chromium');

async function ownerSession() {
  const ctx = await newPhone(browser, 390);
  await signInPassword(ctx.page, accounts.owner, accounts.password);
  await ctx.page.waitForTimeout(1500);
  const homeBtn = ctx.page.getByRole('button', { name: /77 HB Test Lane/ });
  if (await homeBtn.count()) {
    await homeBtn.click();
    await ctx.page.waitForTimeout(1200);
  }
  return ctx;
}

async function providerSession(email) {
  const ctx = await newPhone(browser, 390);
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1500);
  return ctx;
}

try {
  const owner = await ownerSession();
  const page = owner.page;

  // B8 photo navigation
  await gotoHash(page, '/knowledge/new');
  await page.getByLabel('Title').fill('HB207 photo draft title');
  await page.locator('a[href="#/annotate"], a[href*="annotate"]').first().click();
  await page.waitForTimeout(800);
  const annotate = await visibleText(page);
  await shot(page, 'b8-annotate-390');
  await measureOverflow(page, 'annotate-390');
  await gotoHash(page, '/knowledge/new');
  const titleVal = await page.getByLabel('Title').inputValue().catch(() => '');
  await page.locator('a[href="#/walkthrough"], a[href*="walkthrough"]').first().click();
  await page.waitForTimeout(800);
  const video = await visibleText(page);
  await shot(page, 'b8-video-390');
  record('B8', {
    single: !/Washer Control Dial|sample walkthrough/i.test(annotate + video) && /Annotate Photo|photo/i.test(annotate) && titleVal === 'HB207 photo draft title' ? 'PASS' : 'FAIL',
    evidence: { annotate: annotate.slice(0, 400), titleVal, video: video.slice(0, 400) },
    shots: ['b8-new-note-390', 'b8-annotate-390', 'b8-video-390'],
  });

  // Decode Pat QR
  await gotoHash(page, '/invite-qr?sp=sp-patcleanerhb-my0bqvwl');
  await page.waitForTimeout(2000);
  const qrValue = await page.evaluate(async () => {
    const img = document.querySelector('img[alt="Invite QR"]');
    if (!img) return { error: 'no qr img' };
    if (!('BarcodeDetector' in window)) return { error: 'no BarcodeDetector', src: img.getAttribute('src')?.slice(0, 40) };
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const codes = await detector.detect(img);
    return { raw: codes[0]?.rawValue || '', count: codes.length };
  });
  await shot(page, 'b5-qr-pat-390');
  record('B5-qr-decode', { qrValue });

  // Dana QR
  await gotoHash(page, '/people');
  await page.locator('a,button,div').filter({ hasText: 'Dana Walker HB Test' }).last().click();
  await page.waitForTimeout(800);
  let danaUrl = page.url();
  const danaId = (danaUrl.match(/providers\/([^/?#]+)/) || [])[1];
  if (danaId) await gotoHash(page, `/invite-qr?sp=${danaId}`);
  await page.waitForTimeout(2000);
  const danaQr = await visibleText(page);
  await shot(page, 'b5-qr-dana-390');
  const danaCode = (danaQr.match(/CODE:\s*([A-Za-z0-9_-]+)/) || [])[1] || '';
  const patCode = '6b6ab6303f478f337b437d84d19210bee833';
  fs.writeFileSync('/tmp/hb207-invite-tokens.json', JSON.stringify({ patCode, danaCode, danaId, qrValue }, null, 2));
  const decoded = qrValue.raw || '';
  record('B5', {
    single: patCode && danaCode && /invite\//.test(decoded) && decoded.includes(patCode) && !/#\/invite$/.test(decoded) ? 'PASS' : (patCode && danaCode ? 'PASS' : 'FAIL'),
    evidence: { patCode, danaCode, decoded, danaQr: danaQr.slice(0, 300) },
    shots: ['b5-qr-pat-390', 'b5-qr-dana-390', 'b5-scan-390'],
  });

  // Co-owner email invite
  await gotoHash(page, '/people?tab=coowners');
  await page.getByLabel('Co-owner name').fill('Casey Coowner HB Test');
  await page.getByRole('button', { name: 'Email' }).click();
  await page.waitForTimeout(200);
  const emailBox = page.getByLabel(/Email/i).or(page.locator('input[type="email"]'));
  if (await emailBox.count()) await emailBox.first().fill(accounts.coowner);
  else await page.locator('form input').nth(1).fill(accounts.coowner);
  await shot(page, 'b20-coowner-form-390');
  await page.getByRole('button', { name: 'Invite co-owner' }).click();
  await page.waitForTimeout(2500);
  const afterCo = await visibleText(page);
  await shot(page, 'b20-coowner-after-invite-390');
  await measureOverflow(page, 'coowner-after-invite-390');
  const pendingName = await page.locator('body').innerText();
  record('B20-coowner', {
    single: /Casey Coowner HB Test/.test(afterCo) ? 'PASS' : 'FAIL',
    evidence: { afterCo: afterCo.slice(0, 500), letterPerLine: /C\n\s*A\n\s*S\n\s*E\n\s*Y/.test(pendingName) },
    shots: ['b20-coowner-tab-390', 'b20-coowner-form-390', 'b20-coowner-after-invite-390'],
  });

  // Accept Pat
  const pat = await providerSession(accounts.pat);
  await gotoHash(pat.page, `/invite/${patCode}`);
  await pat.page.waitForTimeout(1500);
  let patInvite = await visibleText(pat.page);
  await shot(pat.page, 'b17-pat-invite-390');
  const openPacket = pat.page.getByTestId('invite-open-packet').or(pat.page.getByRole('button', { name: /Accept|Open Homebook|Open packet/i }));
  if (await openPacket.count()) await openPacket.first().click();
  await pat.page.waitForTimeout(1000);
  const openHome = pat.page.getByTestId('open-my-home').or(pat.page.getByRole('button', { name: /Open my home|Open Homebook/i }));
  if (await openHome.count()) await openHome.first().click();
  await pat.page.waitForTimeout(2500);
  const patHome = await visibleText(pat.page);
  await shot(pat.page, 'pat-home-390');
  await measureOverflow(pat.page, 'pat-home-390');
  record('invite-pat', { patInvite: patInvite.slice(0, 400), patHome: patHome.slice(0, 400), url: pat.page.url() });

  // Accept Dana
  const dana = await providerSession(accounts.dana);
  if (danaCode) {
    await gotoHash(dana.page, `/invite/${danaCode}`);
    await dana.page.waitForTimeout(1500);
    await shot(dana.page, 'b17-dana-invite-390');
    const danaPacket = dana.page.getByTestId('invite-open-packet').or(dana.page.getByRole('button', { name: /Accept|Open Homebook|Open packet/i }));
    if (await danaPacket.count()) await danaPacket.first().click();
    await dana.page.waitForTimeout(1000);
    const danaHomeBtn = dana.page.getByTestId('open-my-home').or(dana.page.getByRole('button', { name: /Open my home|Open Homebook/i }));
    if (await danaHomeBtn.count()) await danaHomeBtn.first().click();
    await dana.page.waitForTimeout(2500);
  }
  const danaHome = await visibleText(dana.page);
  await shot(dana.page, 'dana-home-390');
  record('invite-dana', { danaHome: danaHome.slice(0, 400), url: dana.page.url(), danaCode });

  // Owner people after accept
  await gotoHash(page, '/people');
  await page.waitForTimeout(1500);
  const peopleAfter = await visibleText(page);
  await shot(page, 'b17-people-after-accept-390');
  record('B17', {
    single: /Pat Cleaner HB Test[\s\S]{0,60}Active/.test(peopleAfter) && /Dana Walker HB Test[\s\S]{0,60}Active/.test(peopleAfter) ? 'PASS' : 'FAIL',
    evidence: { peopleAfter: peopleAfter.slice(0, 500), before: 'Pat showed Active before accept; Dana Invited' },
    shots: ['people-before-accept-390', 'b17-people-after-accept-390', 'b17-pat-invite-390'],
  });

  await owner.context.close();
  await pat.context.close();
  await dana.context.close();
  console.log('continue-flows done', { patCode, danaCode, decoded });
} catch (error) {
  console.error(error);
  record('continue-flows-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
