import { launch, newPhone, gotoHash, shot, visibleText, measureOverflow, record } from './helpers.mjs';

const browser = await launch('chromium');
const { context, page } = await newPhone(browser, 390);

async function run() {
  // B4 sign-up sample bypass
  await gotoHash(page, '/');
  await shot(page, 'b4-welcome-390');
  await measureOverflow(page, 'welcome-390-chromium');
  const welcome = await visibleText(page);
  await page.getByRole('button', { name: 'Create new account' }).click();
  await page.getByRole('button', { name: /Continue as Homeowner/ }).click();
  await page.waitForTimeout(400);
  const signup = await visibleText(page);
  const nameVal = await page.locator('input').nth(0).inputValue().catch(() => '');
  const contactVal = await page.getByPlaceholder('you@email.com').inputValue().catch(() => '');
  const digits = [];
  for (let i = 1; i <= 6; i++) {
    digits.push(await page.getByLabel(`Digit ${i}`).inputValue().catch(() => ''));
  }
  await shot(page, 'b4-signup-empty-390');
  await measureOverflow(page, 'signup-390-chromium');
  const prefilled = Boolean(nameVal || contactVal || digits.join(''));
  // try sample code anyway
  await page.getByPlaceholder('you@email.com').fill('hb207-b4@example.com');
  for (let i = 1; i <= 6; i++) await page.getByLabel(`Digit ${i}`).fill('482916'[i - 1]);
  await page.getByRole('button', { name: 'Verify & Continue' }).click();
  await page.waitForTimeout(1500);
  const afterSample = await visibleText(page);
  await shot(page, 'b4-signup-sample-code-390');
  const bypassed = /Add your home|Alex, the house remembers|Chelsea/i.test(afterSample) && !/did not work|Check your email|could not|invalid/i.test(afterSample);

  // B4 sign-in
  await gotoHash(page, '/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(400);
  const signin = await visibleText(page);
  await shot(page, 'b4-signin-390');
  await measureOverflow(page, 'signin-390-chromium');
  const signinPrefilled = /Alex Chen|555-0148|482916/.test(signin);

  const b4pass = !prefilled && !bypassed && !signinPrefilled && !/Alex, the house remembers/.test(afterSample);
  record('B4', {
    single: b4pass ? 'PASS' : 'FAIL',
    evidence: { welcome: welcome.slice(0, 180), signup: signup.slice(0, 240), nameVal, contactVal, digits, afterSample: afterSample.slice(0, 300), signin: signin.slice(0, 240), prefilled, bypassed, signinPrefilled },
    shots: ['b4-welcome-390', 'b4-signup-empty-390', 'b4-signup-sample-code-390', 'b4-signin-390'],
  });

  // B5 scan
  await gotoHash(page, '/scan');
  await page.waitForTimeout(800);
  const scan = await visibleText(page);
  await shot(page, 'b5-scan-390');
  await measureOverflow(page, 'scan-390-chromium');
  await page.getByLabel('Invite code or link').fill('HB-HOME');
  await page.getByRole('button', { name: 'Open invite' }).click();
  await page.waitForTimeout(800);
  const afterCode = await visibleText(page);
  await shot(page, 'b5-scan-hb-home-390');
  const fakeScan = /Chelsea Apt 4B detected|maria@cleanpro/.test(scan + afterCode);
  record('B5-scan', {
    single: fakeScan ? 'FAIL' : 'PASS',
    evidence: { scan: scan.slice(0, 300), afterCode: afterCode.slice(0, 300), fakeScan },
    shots: ['b5-scan-390', 'b5-scan-hb-home-390'],
  });

  // B9 forgot password control
  await gotoHash(page, '/');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Use a password' }).click();
  const pwScreen = await visibleText(page);
  await shot(page, 'b9-password-signin-390');
  const hasForgot = /Forgot password/.test(pwScreen);
  record('B9-forgot', {
    single: hasForgot ? 'PASS' : 'FAIL',
    evidence: { pwScreen: pwScreen.slice(0, 300), hasForgot },
    shots: ['b9-password-signin-390'],
  });

  // B16 feedback
  await gotoHash(page, '/');
  const feedbackBtn = page.getByRole('button', { name: /Feedback/i }).or(page.getByText('Feedback', { exact: true }));
  if (await page.locator('.feedback-dock, [data-testid="app-feedback"], button:has-text("Feedback")').count()) {
    await page.locator('button:has-text("Feedback")').first().click().catch(() => {});
  } else {
    // edge tab
    const tab = page.locator('text=Feedback').first();
    if (await tab.count()) await tab.click();
  }
  await page.waitForTimeout(500);
  const feedback = await visibleText(page);
  await shot(page, 'b16-feedback-390');
  await measureOverflow(page, 'feedback-390-chromium');
  const sampleFeedback = /Multi-session draft invoices|HB-2048|Invoicing/.test(feedback);
  record('B16', {
    single: sampleFeedback ? 'FAIL' : (/Feedback|Bug|Idea/.test(feedback) ? 'PASS' : 'FAIL'),
    evidence: { feedback: feedback.slice(0, 400), sampleFeedback },
    shots: ['b16-feedback-390'],
  });

  // leftover sample routes
  for (const route of ['/annotate', '/reschedule', '/referrals', '/scan', '/walkthrough', '/voice-message', '/receipt-scan']) {
    await gotoHash(page, route);
    const text = await visibleText(page);
    await shot(page, `route-${route.replace('/', '')}-signedout-390`);
    record(`route${route}`, { signedOutText: text.slice(0, 240) });
  }
}

try {
  await run();
  console.log('signed-out checks done');
} catch (error) {
  console.error(error);
  record('signed-out-error', { error: String(error) });
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
}
