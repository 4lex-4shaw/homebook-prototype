import fs from 'node:fs';
import {
  launch, newPhone, gotoHash, shot, visibleText, measureOverflow, signInPassword, creds, record,
} from './helpers.mjs';

const accounts = creds();
const tokens = JSON.parse(fs.readFileSync('/tmp/hb207-invite-tokens.json', 'utf8'));
const browser = await launch('chromium');

async function signInHome(email, homeName) {
  const ctx = await newPhone(browser, 390);
  await signInPassword(ctx.page, email, accounts.password);
  await ctx.page.waitForTimeout(1600);
  if (homeName) {
    const btn = ctx.page.getByRole('button', { name: new RegExp(homeName) });
    if (await btn.count()) {
      await btn.first().click();
      await ctx.page.waitForTimeout(1400);
    }
  }
  return ctx;
}

async function step(id, fn) {
  try {
    await fn();
  } catch (error) {
    record(id, { single: 'FAIL', error: String(error) });
    console.error(id, error);
  }
}

try {
  const owner = await signInHome(accounts.owner, '77 HB Test Lane');
  const page = owner.page;

  await step('B8', async () => {
    await gotoHash(page, '/knowledge/new');
    const hrefs = await page.locator('a').evaluateAll((as) => as.map((a) => ({ href: a.getAttribute('href'), text: a.textContent })));
    await page.getByLabel('Title').fill('HB207 photo draft title');
    const photo = page.getByText('Photo', { exact: false }).filter({ hasText: 'Photo' });
    const chooserPromise = page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null);
    await page.locator('a').filter({ hasText: 'Photo' }).first().click();
    const chooser = await chooserPromise;
    if (chooser) {
      // 1x1 jpeg
      const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
      fs.writeFileSync('/tmp/hb207-photo.jpg', jpeg);
      await chooser.setFiles('/tmp/hb207-photo.jpg');
    }
    await page.waitForTimeout(1000);
    const annotate = await visibleText(page);
    await shot(page, 'b8-annotate-390');
    await page.getByRole('button', { name: /Back/ }).or(page.getByText('← Back')).first().click().catch(() => {});
    await page.waitForTimeout(600);
    if (!/New Note/.test(await visibleText(page))) await gotoHash(page, '/knowledge/new');
    const titleVal = await page.getByLabel('Title').inputValue().catch(() => '');
    await page.locator('a').filter({ hasText: 'Video' }).first().click();
    await page.waitForTimeout(700);
    const video = await visibleText(page);
    await shot(page, 'b8-video-390');
    const sample = /Washer Control Dial|sample walkthrough/i.test(annotate + video);
    const opened = /Annotate Photo|Choose a photo|Add a photo/i.test(annotate);
    record('B8', {
      single: !sample && opened ? 'PASS' : 'FAIL',
      evidence: { hrefs: hrefs.filter((h) => /photo|video|annotate|walk/i.test(`${h.href} ${h.text}`)), annotate: annotate.slice(0, 400), titleVal, video: video.slice(0, 300), sample, opened, chooser: Boolean(chooser) },
      shots: ['b8-new-note-390', 'b8-annotate-390', 'b8-video-390'],
    });
  });

  await step('B20-coowner', async () => {
    await gotoHash(page, '/people?tab=coowners');
    await page.getByLabel('Co-owner name').fill('Casey Coowner HB Test');
    await page.getByTestId('invite-channel-email').click();
    await page.locator('input[type="email"]').fill(accounts.coowner);
    await shot(page, 'b20-coowner-form-390');
    await page.getByRole('button', { name: 'Invite co-owner' }).click();
    await page.waitForTimeout(2500);
    const afterCo = await visibleText(page);
    await shot(page, 'b20-coowner-after-invite-390');
    await measureOverflow(page, 'coowner-after-invite-390');
    const inviteUrl = (afterCo.match(/https?:\/\/\S+#\/invite\/[A-Za-z0-9_-]+/) || [])[0] || '';
    fs.writeFileSync('/tmp/hb207-coowner-invite.json', JSON.stringify({ afterCo: afterCo.slice(0, 600), inviteUrl }, null, 2));
    record('B20-coowner', {
      single: /Casey Coowner HB Test/.test(afterCo) ? 'PASS' : 'FAIL',
      evidence: { afterCo: afterCo.slice(0, 500), inviteUrl },
      shots: ['b20-coowner-form-390', 'b20-coowner-after-invite-390'],
    });
  });

  // Accept helpers
  await step('invite-pat', async () => {
    const pat = await signInHome(accounts.pat);
    await gotoHash(pat.page, `/invite/${tokens.patCode}`);
    await pat.page.waitForTimeout(1500);
    await shot(pat.page, 'b17-pat-invite-390');
    const inviteText = await visibleText(pat.page);
    const packet = pat.page.getByTestId('invite-open-packet');
    if (await packet.count()) await packet.click();
    else {
      const btn = pat.page.getByRole('button', { name: /Accept|Open/i });
      if (await btn.count()) await btn.first().click();
    }
    await pat.page.waitForTimeout(1200);
    const openHome = pat.page.getByTestId('open-my-home');
    if (await openHome.count()) await openHome.click();
    await pat.page.waitForTimeout(2500);
    const home = await visibleText(pat.page);
    await shot(pat.page, 'pat-home-390');
    await measureOverflow(pat.page, 'pat-today-390');
    record('invite-pat', { inviteText: inviteText.slice(0, 400), home: home.slice(0, 400), url: pat.page.url() });
    await pat.context.close();
  });

  await step('invite-dana', async () => {
    const dana = await signInHome(accounts.dana);
    await gotoHash(dana.page, `/invite/${tokens.danaCode}`);
    await dana.page.waitForTimeout(1500);
    await shot(dana.page, 'b17-dana-invite-390');
    const inviteText = await visibleText(dana.page);
    const packet = dana.page.getByTestId('invite-open-packet');
    if (await packet.count()) await packet.click();
    await dana.page.waitForTimeout(1200);
    const openHome = dana.page.getByTestId('open-my-home');
    if (await openHome.count()) await openHome.click();
    await dana.page.waitForTimeout(2500);
    const home = await visibleText(dana.page);
    await shot(dana.page, 'dana-home-390');
    await measureOverflow(dana.page, 'dana-today-390');
    record('invite-dana', { inviteText: inviteText.slice(0, 400), home: home.slice(0, 400), url: dana.page.url() });
    await dana.context.close();
  });

  await step('B17', async () => {
    await gotoHash(page, '/people');
    await page.waitForTimeout(2000);
    const peopleAfter = await visibleText(page);
    await shot(page, 'b17-people-after-accept-390');
    const patActive = /Pat Cleaner HB Test[\s\S]{0,80}Active/.test(peopleAfter);
    const danaActive = /Dana Walker HB Test[\s\S]{0,80}Active/.test(peopleAfter);
    record('B17', {
      single: patActive && danaActive ? 'PASS' : 'FAIL',
      evidence: { peopleAfter: peopleAfter.slice(0, 500), patActive, danaActive, beforeAcceptPatWasActive: true },
      shots: ['people-before-accept-390', 'b17-people-after-accept-390'],
    });
  });

  await owner.context.close();
  console.log('remaining partial done');
} catch (error) {
  console.error(error);
  record('remaining-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
