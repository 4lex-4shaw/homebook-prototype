#!/usr/bin/env node
/**
 * Phone-frame overflow sweep. Layout only: no functional bug checks.
 *
 * Env:
 *   HB_BASE          preview origin with trailing slash path
 *   HB_BUILD         pr | main
 *   HB_ENGINE        chromium | webkit
 *   HB_SLICE         signed-out | owner | coowner | provider | overlays | all
 *   HB_WIDTHS        comma list, default 375,390,402,430
 */
import { chromium, webkit, devices } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const STATE_DIR = '/tmp/hb-phone-state';
const BASE = process.env.HB_BASE || 'http://127.0.0.1:4173/homebook-prototype/';
const BUILD = process.env.HB_BUILD || 'pr';
const ENGINE = process.env.HB_ENGINE || 'chromium';
const SLICE = process.env.HB_SLICE || 'all';
const WIDTHS = (process.env.HB_WIDTHS || '375,390,402,430').split(',').map((n) => Number(n.trim()));
const HEIGHTS = { 375: 667, 390: 844, 402: 874, 430: 932 };
const IPHONE_UA = devices['iPhone 14'].userAgent;
const SAFE = { top: 59, right: 0, bottom: 34, left: 0 };

const accounts = existsSync(join(STATE_DIR, 'accounts.json'))
  ? JSON.parse(readFileSync(join(STATE_DIR, 'accounts.json'), 'utf8'))
  : null;

const SIGNED_OUT = [
  { id: 'welcome', hash: '#/' },
  { id: 'scan', hash: '#/scan' },
  { id: 'invite-open', hash: '#/invite' },
  { id: 'reset-password', hash: '#/reset-password' },
  { id: 'set-password', hash: '#/set-password' },
  { id: 'recover-sample', hash: '#/recover/sample' },
  { id: 'pass-missing', hash: '#/pass/missing-token' },
  { id: 'yes-missing', hash: '#/yes/missing-token' },
  { id: 'review', hash: '#/review' },
  { id: 'not-found', hash: '#/this-route-does-not-exist' },
];

const SIGNED_OUT_FLOWS = [
  { id: 'role-picker', actions: [{ click: 'Create new account' }] },
  { id: 'signup-owner', actions: [{ click: 'Create new account' }, { click: 'Continue as Homeowner' }] },
  { id: 'signup-provider', actions: [{ click: 'Create new account' }, { click: 'Continue as Provider' }] },
  { id: 'signin', actions: [{ click: 'Sign in' }] },
  { id: 'signin-password', actions: [{ click: 'Sign in' }, { click: 'Use a password' }] },
];

const OWNER_ROUTES = [
  '/', '/house', '/house?tab=rooms', '/house?tab=access', '/house?tab=photos', '/house?tab=notes',
  '/house/print', '/people', '/people?tab=coowners', '/people?invite=1', '/messages', '/wallet',
  '/schedule', '/calendar', '/settings', '/notifications', '/profile', '/household', '/home-profile',
  '/photo', '/invite-hub', '/invite-qr', '/invite-qr?role=coowner', '/scan', '/visibility',
  '/vendor-pass', '/emergency', '/knowledge/new', '/knowledge/dictate', '/knowledge/proposals',
  '/search', '/search?q=phone', '/providers/new', '/join-requests', '/backup', '/feedback',
  '/notify-settings', '/referrals', '/annotate', '/walkthrough', '/voice-message', '/confirm-visit',
  '/reschedule', '/cancel-visit', '/clock-out', '/invoice-draft', '/receipt-scan', '/payout-gate',
  '/invoice-push', '/cancel-fee', '/add-home', '/today', '/home', '/my-home', '/knowledge',
  '/packet', '/packet/cleaner', '/packet/dog_walker', '/share', '/export', '/visits', '/providers',
  '/voice',
];

const PROVIDER_ROUTES = [
  '/sp', '/sp/schedule', '/sp/homes', '/sp/clients', '/sp/payments', '/sp/profile', '/messages',
  '/settings', '/notifications', '/wallet', '/feedback', '/scan', '/emergency', '/receipt-scan',
  '/clock-out', '/invoice-draft', '/payout-gate', '/notify-settings',
];

const OVERLAYS_OWNER = [
  { id: 'owner-feedback-sheet', hash: '#/', open: async (page) => {
    const tab = page.locator('.app-feedback-tab, [data-testid="app-feedback-button"]');
    if (await tab.count()) await tab.first().click({ force: true });
    else await page.evaluate(() => document.querySelector('.app-feedback-tab')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  } },
  { id: 'owner-emergency-sheet', hash: '#/house?tab=access', open: async (page) => {
    const btn = page.getByTestId('emergency-open');
    if (await btn.count()) await btn.click();
  } },
  { id: 'owner-invite-sheet', hash: '#/people?invite=1' },
  { id: 'owner-new-event-sheet', hash: '#/schedule', open: async (page) => {
    const btn = page.getByRole('button', { name: 'New event' });
    if (await btn.count()) await btn.click();
  } },
  { id: 'owner-note-save-sheet', hash: '#/knowledge/new' },
  { id: 'owner-coowner-remove', hash: '#/people?tab=coowners', open: async (page) => {
    const btn = page.getByRole('button', { name: /Remove|Cancel/ }).first();
    if (await btn.count()) await btn.click();
  } },
  { id: 'owner-settings-signout-visible', hash: '#/settings' },
  { id: 'owner-wallet-pay', hash: '#/wallet' },
];

function hashUrl(hash) {
  const clean = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  return `${BASE}${clean}`;
}

function wants(slice) {
  return SLICE === 'all' || SLICE === slice;
}

async function measure(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const doc = document.documentElement;
    const body = document.body;
    const describe = (el) => {
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}`
        : '';
      const testid = el.getAttribute('data-testid');
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      return {
        tag: el.tagName.toLowerCase(),
        id,
        className: cls,
        testid: testid || '',
        text,
        selector: `${el.tagName.toLowerCase()}${id}${cls}${testid ? `[data-testid="${testid}"]` : ''}`,
      };
    };
    const overflowing = [];
    const all = [...document.querySelectorAll('body *')];
    for (const el of all) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const leftSpill = rect.left < -1;
      const rightSpill = rect.right > vw + 1;
      if (!leftSpill && !rightSpill) continue;
      overflowing.push({
        ...describe(el),
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        leftSpill,
        rightSpill,
        overflowX: style.overflowX,
        position: style.position,
      });
      if (overflowing.length >= 25) break;
    }
    return {
      innerWidth: vw,
      clientWidth: doc.clientWidth,
      docScrollWidth: doc.scrollWidth,
      bodyScrollWidth: body.scrollWidth,
      bodyClientWidth: body.clientWidth,
      docOverflow: doc.scrollWidth > doc.clientWidth + 1,
      bodyOverflow: body.scrollWidth > body.clientWidth + 1,
      overflowing,
      heading: (document.querySelector('h1,h2,.v3-title,.page-title')?.textContent || '').trim().slice(0, 80),
      bodySnippet: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 180),
      url: location.href,
    };
  });
}

async function settle(page) {
  await page.waitForTimeout(700);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  await page.waitForTimeout(250);
}

async function runActions(page, actions = []) {
  for (const action of actions) {
    if (action.click) {
      const btn = page.getByRole('button', { name: action.click }).or(page.getByRole('link', { name: action.click }));
      if (await btn.count()) await btn.first().click();
      await settle(page);
    }
  }
}

async function visit(page, spec) {
  const target = spec.hash ? hashUrl(spec.hash) : hashUrl(spec.route || '#/');
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await settle(page);
  if (spec.actions) await runActions(page, spec.actions);
  if (spec.open) {
    try { await spec.open(page); } catch { /* overlay optional */ }
    await settle(page);
  }
}

async function login(page, email, password) {
  await page.goto(hashUrl('#/'), { waitUntil: 'domcontentloaded' });
  await settle(page);
  const signIn = page.getByRole('button', { name: 'Sign in' });
  if (await signIn.count()) await signIn.click();
  await settle(page);
  const usePassword = page.getByRole('button', { name: 'Use a password' });
  if (await usePassword.count()) await usePassword.click();
  await settle(page);
  const emailBox = page.locator('input[type="email"], input[autocomplete="username"]').first();
  if (await emailBox.count()) await emailBox.fill(email);
  const passBox = page.locator('input[type="password"]').first();
  if (await passBox.count()) await passBox.fill(password);
  const submit = page.getByRole('button', { name: 'Sign in', exact: true });
  if (await submit.count()) await submit.click();
  await page.waitForTimeout(2500);
}

async function discoverDynamic(page, persona) {
  const found = { providers: [], threads: [], visits: [], notes: [], invoices: [], clients: [] };
  const routes = persona === 'provider'
    ? ['#/sp', '#/sp/homes', '#/messages', '#/sp/schedule', '#/sp/payments']
    : ['#/', '#/people', '#/messages', '#/schedule', '#/house', '#/wallet', '#/visits'];
  for (const hash of routes) {
    await page.goto(hashUrl(hash), { waitUntil: 'domcontentloaded' });
    await settle(page);
    const ids = await page.evaluate(() => {
      const hrefs = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') || '');
      const grab = (re) => [...new Set(hrefs.flatMap((h) => {
        const m = h.match(re);
        return m ? [m[1]] : [];
      }))];
      return {
        providers: grab(/providers\/([^/?#]+)/),
        threads: grab(/messages\/([^/?#]+)/),
        visits: grab(/visits\/([^/?#]+)/),
        notes: grab(/(?:knowledge|note)\/([^/?#]+)/).filter((id) => !['new', 'proposals', 'dictate'].includes(id)),
        invoices: grab(/invoice\/([^/?#]+)/),
        clients: grab(/sp\/clients\/([^/?#]+)/),
      };
    });
    for (const key of Object.keys(found)) found[key].push(...ids[key]);
  }
  for (const key of Object.keys(found)) found[key] = [...new Set(found[key])];
  return found;
}

function dynamicRoutes(found, persona) {
  const routes = [];
  for (const id of found.providers) {
    routes.push(`/providers/${id}`, `/providers/${id}/edit`, `/providers/${id}/remove`, `/book/${id}`, `/voice/${id}`);
  }
  for (const id of found.threads) routes.push(`/messages/${id}`, `/propose/${id}`);
  for (const id of found.visits) routes.push(`/visits/${id}`);
  for (const id of found.notes) routes.push(`/knowledge/${id}`, `/note/${id}`);
  for (const id of found.invoices) routes.push(`/invoice/${id}`, `/invoice/${id}/pay`, `/invoice/${id}/paid`);
  for (const id of found.clients) routes.push(`/sp/clients/${id}`);
  if (persona === 'provider') return routes.filter((r) => !r.startsWith('/providers/') || r === '/providers' || true);
  return routes;
}

async function launch() {
  const type = ENGINE === 'webkit' ? webkit : chromium;
  return type.launch();
}

async function newPage(browser, width, storageState) {
  const height = HEIGHTS[width] || 844;
  const context = await browser.newContext({
    viewport: { width, height },
    userAgent: IPHONE_UA,
    deviceScaleFactor: ENGINE === 'webkit' ? 3 : 2,
    isMobile: true,
    hasTouch: true,
    storageState,
  });
  await context.addInitScript((safe) => {
    const style = document.createElement('style');
    style.setAttribute('data-phone-safe-area', '1');
    style.textContent = `
      :root {
        --sat: ${safe.top}px;
        --sab: ${safe.bottom}px;
      }
      html {
        padding-top: ${safe.top}px !important;
        padding-right: ${safe.right}px !important;
        padding-bottom: ${safe.bottom}px !important;
        padding-left: ${safe.left}px !important;
      }
    `;
    document.documentElement.appendChild(style);
  }, SAFE);
  const page = await context.newPage();
  return { context, page };
}

async function record(results, page, meta) {
  const metrics = await measure(page);
  const overflow = metrics.docOverflow || metrics.bodyOverflow || metrics.overflowing.length > 0;
  const row = { ...meta, ...metrics, overflow };
  results.push(row);
  if (overflow) {
    const dir = join(ROOT, 'screenshots', BUILD, ENGINE, String(meta.width));
    mkdirSync(dir, { recursive: true });
    const file = `${meta.persona}-${meta.screen}`.replace(/[^a-zA-Z0-9._-]+/g, '_');
    await page.screenshot({ path: join(dir, `${file}.png`), fullPage: false });
    row.screenshot = `screenshots/${BUILD}/${ENGINE}/${meta.width}/${file}.png`;
  }
  const flag = overflow ? 'OVERFLOW' : 'ok';
  console.log(`${flag} ${BUILD} ${ENGINE} ${meta.width} ${meta.persona} ${meta.screen} doc=${metrics.docScrollWidth}/${metrics.clientWidth} spills=${metrics.overflowing.length}`);
}

async function sweepPersona(browser, persona, email, password, storagePath, results) {
  const routes = persona === 'provider' ? PROVIDER_ROUTES : OWNER_ROUTES;
  for (const width of WIDTHS) {
    const storageOriginMatches = BASE.includes('127.0.0.1:4173');
    const storage = storageOriginMatches && existsSync(storagePath) ? storagePath : undefined;
    const { context, page } = await newPage(browser, width, storage);
    try {
      const startHash = persona === 'provider' ? '#/sp' : '#/';
      if (!storage) await login(page, email, password);
      else {
        await page.goto(hashUrl(startHash), { waitUntil: 'domcontentloaded' });
        await settle(page);
      }
      let body = await page.locator('body').innerText();
      const signedIn = /77 HB Phone Test/.test(body) || (/Today|Inbox|People|Wallet|Homes/.test(body) && !/Create new account|One living manual/.test(body));
      if (!signedIn) {
        await login(page, email, password);
        await page.goto(hashUrl(startHash), { waitUntil: 'domcontentloaded' });
        await settle(page);
        body = await page.locator('body').innerText();
      }
      if (!/77 HB Phone Test/.test(body) && /Create new account|One living manual/.test(body)) {
        throw new Error(`${persona} was not signed in at width ${width}`);
      }
      const found = await discoverDynamic(page, persona);
      const allRoutes = [...routes, ...dynamicRoutes(found, persona)];
      for (const route of allRoutes) {
        const screen = route.replace(/^\//, '').replace(/[/?=&]/g, '_') || 'today';
        try {
          await visit(page, { hash: `#${route}` });
          await record(results, page, { build: BUILD, engine: ENGINE, width, persona, screen, route });
        } catch (err) {
          results.push({ build: BUILD, engine: ENGINE, width, persona, screen, route, error: String(err), overflow: false });
          console.log(`ERROR ${persona} ${route}: ${err.message}`);
        }
      }
      if (persona !== 'provider' && wants('overlays')) {
        for (const overlay of OVERLAYS_OWNER) {
          try {
            await visit(page, overlay);
            await record(results, page, { build: BUILD, engine: ENGINE, width, persona, screen: overlay.id, route: overlay.hash });
          } catch (err) {
            results.push({ build: BUILD, engine: ENGINE, width, persona, screen: overlay.id, error: String(err), overflow: false });
          }
        }
      }
      if (persona === 'provider') {
        try {
          await visit(page, { hash: '#/sp', open: async (p) => {
            const restock = p.getByRole('button', { name: /Running low|Restock/i });
            if (await restock.count()) await restock.first().click();
          } });
          await record(results, page, { build: BUILD, engine: ENGINE, width, persona, screen: 'provider-running-low', route: '#/sp' });
        } catch (err) {
          results.push({ build: BUILD, engine: ENGINE, width, persona, screen: 'provider-running-low', error: String(err), overflow: false });
        }
      }
    } finally {
      await context.close();
    }
  }
}

async function sweepSignedOut(browser, results) {
  for (const width of WIDTHS) {
    const { context, page } = await newPage(browser, width);
    try {
      for (const spec of SIGNED_OUT) {
        try {
          await visit(page, spec);
          await record(results, page, { build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: spec.id, route: spec.hash });
        } catch (err) {
          results.push({ build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: spec.id, error: String(err), overflow: false });
        }
      }
      for (const spec of SIGNED_OUT_FLOWS) {
        try {
          await page.goto(hashUrl('#/'), { waitUntil: 'domcontentloaded' });
          await settle(page);
          await runActions(page, spec.actions);
          await record(results, page, { build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: spec.id, route: '#/' });
        } catch (err) {
          results.push({ build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: spec.id, error: String(err), overflow: false });
        }
      }
      if (accounts?.helperInviteUrl) {
        await page.goto(accounts.helperInviteUrl.replace('http://127.0.0.1:4173/homebook-prototype/', BASE), { waitUntil: 'domcontentloaded' });
        await settle(page);
        await record(results, page, { build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: 'helper-invite', route: accounts.helperInviteUrl });
      }
      if (accounts?.coInviteUrl) {
        await page.goto(accounts.coInviteUrl.replace('http://127.0.0.1:4173/homebook-prototype/', BASE), { waitUntil: 'domcontentloaded' });
        await settle(page);
        await record(results, page, { build: BUILD, engine: ENGINE, width, persona: 'signed-out', screen: 'coowner-invite', route: accounts.coInviteUrl });
      }
    } finally {
      await context.close();
    }
  }
}

async function main() {
  mkdirSync(join(ROOT, 'results'), { recursive: true });
  const browser = await launch();
  const results = [];
  try {
    if (wants('signed-out')) await sweepSignedOut(browser, results);
    if (accounts && wants('owner')) {
      await sweepPersona(browser, 'owner', accounts.owner.email, accounts.password, join(STATE_DIR, 'owner.json'), results);
    }
    if (accounts && wants('coowner')) {
      await sweepPersona(browser, 'coowner', accounts.co.email, accounts.password, join(STATE_DIR, 'coowner.json'), results);
    }
    if (accounts && wants('provider')) {
      await sweepPersona(browser, 'provider', accounts.sp.email, accounts.password, join(STATE_DIR, 'provider.json'), results);
    }
    if (wants('overlays') && SLICE === 'overlays' && accounts) {
      await sweepPersona(browser, 'owner', accounts.owner.email, accounts.password, join(STATE_DIR, 'owner.json'), results);
    }
  } finally {
    await browser.close();
  }
  const out = join(ROOT, 'results', `${BUILD}-${ENGINE}-${SLICE}.json`);
  writeFileSync(out, JSON.stringify({ build: BUILD, engine: ENGINE, slice: SLICE, widths: WIDTHS, count: results.length, results }, null, 2));
  const overflows = results.filter((r) => r.overflow);
  console.log(`Wrote ${out} rows=${results.length} overflows=${overflows.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
