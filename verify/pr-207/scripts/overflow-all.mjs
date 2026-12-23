import {
  launch, newPhone, gotoHash, signInPassword, creds, measureOverflow, shot, visibleText, record,
} from './helpers.mjs';

const accounts = creds();
const widths = [375, 390, 402, 430];
const ownerRoutes = [
  '/', '/house', '/people', '/messages', '/wallet', '/schedule', '/settings', '/backup',
  '/home-profile', '/household', '/profile', '/invite-hub', '/vendor-pass', '/emergency',
  '/knowledge/new', '/annotate', '/walkthrough', '/notifications', '/join-requests',
  '/search', '/access', '/feedback',
];
const providerRoutes = [
  '/sp', '/house', '/sp/schedule', '/sp/homes', '/messages', '/sp/payments', '/sp/profile',
  '/notifications', '/receipt-scan', '/clock-out',
];
const signedOut = ['/', '/scan', '/feedback'];

async function sweep(browserName, width, persona, email, routes, prefix) {
  const browser = await launch(browserName);
  const ctx = await newPhone(browser, width);
  try {
    if (email) {
      await signInPassword(ctx.page, email, accounts.password);
      await ctx.page.waitForTimeout(1400);
      const home = ctx.page.getByRole('button', { name: /77 HB Test Lane|HB Test Nickname/ });
      if (await home.count()) {
        await home.first().click();
        await ctx.page.waitForTimeout(1000);
      }
    }
    for (const route of routes) {
      await gotoHash(ctx.page, route);
      await ctx.page.waitForTimeout(400);
      const label = `${prefix}-${route.replace(/\W+/g, '_') || 'root'}-${width}-${browserName}`;
      const metrics = await measureOverflow(ctx.page, label);
      if (metrics.docOverflow > 0 || metrics.offenderCount > 0) {
        await shot(ctx.page, `overflow-${label}`);
      }
    }
    if (persona === 'owner' && width === 390) {
      await gotoHash(ctx.page, '/messages');
      const row = ctx.page.locator('a.v3-inbox-row').first();
      if (await row.count()) {
        await row.click();
        await ctx.page.waitForTimeout(700);
        await measureOverflow(ctx.page, `${prefix}-chat-${width}-${browserName}`);
        await shot(ctx.page, `overflow-${prefix}-chat-${width}-${browserName}`);
      }
      await gotoHash(ctx.page, '/people?tab=coowners');
      await measureOverflow(ctx.page, `${prefix}-coowners-${width}-${browserName}`);
    }
    if (persona === 'provider' && width === 390) {
      await gotoHash(ctx.page, '/sp');
      const running = ctx.page.getByRole('button', { name: 'Running low' });
      if (await running.count()) {
        await running.click();
        await ctx.page.waitForTimeout(400);
        await measureOverflow(ctx.page, `${prefix}-restock-sheet-${width}-${browserName}`);
        await shot(ctx.page, `overflow-${prefix}-restock-${width}-${browserName}`);
      }
    }
  } finally {
    await ctx.context.close();
    await browser.close();
  }
}

try {
  for (const width of widths) {
    await sweep('chromium', width, 'signed-out', null, signedOut, 'signedout');
    await sweep('chromium', width, 'owner', accounts.owner, ownerRoutes, 'owner');
    await sweep('chromium', width, 'coowner', accounts.coowner, ownerRoutes, 'coowner');
    await sweep('chromium', width, 'provider', accounts.pat, providerRoutes, 'pat');
    await sweep('chromium', width, 'walker', accounts.dana, providerRoutes, 'dana');
  }
  await sweep('webkit', 390, 'signed-out', null, signedOut, 'signedout');
  await sweep('webkit', 390, 'owner', accounts.owner, ownerRoutes, 'owner');
  await sweep('webkit', 390, 'coowner', accounts.coowner, ownerRoutes, 'coowner');
  await sweep('webkit', 390, 'provider', accounts.pat, providerRoutes, 'pat');
  await sweep('webkit', 390, 'walker', accounts.dana, providerRoutes, 'dana');
  for (const width of [375, 402, 430]) {
    await sweep('webkit', width, 'owner', accounts.owner, ['/', '/house', '/people', '/messages', '/schedule', '/settings'], 'owner');
    await sweep('webkit', width, 'provider', accounts.pat, ['/sp', '/house', '/messages', '/sp/profile'], 'pat');
  }
  record('overflow-sweep', { single: 'DONE', note: 'See overflow array' });
  console.log('overflow-all done');
} catch (error) {
  console.error(error);
  record('overflow-sweep', { single: 'FAIL', error: String(error) });
  process.exitCode = 1;
}
