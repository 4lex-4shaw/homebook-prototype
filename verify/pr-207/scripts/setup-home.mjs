import { launch, newPhone, gotoHash, shot, visibleText, signInPassword, creds, record } from './helpers.mjs';

const accounts = creds();
const browser = await launch('chromium');
const { context, page } = await newPhone(browser, 390);

try {
  await gotoHash(page, '/feedback');
  await page.waitForTimeout(600);
  const feedback = await visibleText(page);
  await shot(page, 'b16-feedback-page-390');
  const sample = /Multi-session draft invoices|HB-2048|Invoicing/.test(feedback);
  const emptyish = /What should change|Feedback for the app|A bug, a rough step/.test(feedback);
  record('B16', {
    single: sample ? 'FAIL' : emptyish ? 'PASS' : 'FAIL',
    evidence: { feedback: feedback.slice(0, 500), sample, emptyish },
    shots: ['b16-feedback-page-390'],
  });

  await signInPassword(page, accounts.owner, accounts.password);
  await page.waitForTimeout(2000);
  let text = await visibleText(page);
  await shot(page, 'setup-owner-after-signin-390');
  record('setup-owner-signin', { text: text.slice(0, 400) });

  if (/Add your home|Home address|Open Today/i.test(text)) {
    await page.getByTestId('home-address').fill(accounts.homeAddress);
    await page.getByRole('button', { name: /Open Today/i }).click();
    await page.waitForTimeout(3500);
    text = await visibleText(page);
    await shot(page, 'setup-owner-home-390');
  }
  record('setup-owner-home', { text: text.slice(0, 500), url: page.url() });
  console.log(text.slice(0, 500));
} catch (error) {
  console.error(error);
  await shot(page, 'setup-owner-error');
  record('setup-owner-error', { error: String(error), text: await visibleText(page).catch(() => '') });
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
