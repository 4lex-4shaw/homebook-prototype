import { chromium, webkit } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const creds = JSON.parse(readFileSync('/tmp/hb-r1-phone/creds.json', 'utf8'));
const seed = JSON.parse(readFileSync('/tmp/hb-r1-phone/seed.json', 'utf8'));
const BASE = 'http://127.0.0.1:4173/homebook-prototype/';
const ROOT = dirname(fileURLToPath(import.meta.url));
const WIDTHS = [375, 390, 402, 430];
const HEIGHTS = { 375: 812, 390: 844, 402: 874, 430: 932 };
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const engines = [
  { name: 'chromium', launcher: chromium, scale: 2 },
  { name: 'webkit', launcher: webkit, scale: 3 },
];

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function hash(path) {
  return `${BASE}#${path}`;
}

const signedOutRoutes = [
  { id: 'welcome', path: '/', setup: 'welcome' },
  { id: 'role-picker', path: '/', setup: 'role' },
  { id: 'signup-owner', path: '/', setup: 'signup-owner' },
  { id: 'signup-provider', path: '/', setup: 'signup-provider' },
  { id: 'signin', path: '/', setup: 'signin' },
  { id: 'signin-password', path: '/', setup: 'signin-password' },
  { id: 'scan', path: '/scan' },
  { id: 'invite', path: '/invite' },
  { id: 'helper-invite', path: `/invite/${seed.unusedHelperInviteToken}` },
  { id: 'coowner-invite', path: `/invite/${seed.unusedCoownerInviteToken}` },
  { id: 'reset-password', path: '/reset-password' },
  { id: 'set-password', path: '/set-password' },
  { id: 'recover-missing', path: '/recover/not-a-real-code' },
  { id: 'pass-missing', path: '/pass/missing-token' },
  { id: 'confirm-missing', path: '/yes/missing-token' },
  { id: 'review', path: '/review' },
  { id: 'not-found', path: '/this-route-does-not-exist' },
  { id: 'feedback', path: '/feedback' },
  { id: 'add-home', path: '/add-home' },
];

function ownerRoutes() {
  const sp = seed.spId;
  const visit = seed.visitId;
  const thread = seed.threadId;
  const note = seed.noteId;
  const invoice = seed.invoiceId;
  return [
    { id: 'today', path: '/' },
    { id: 'house', path: '/house' },
    { id: 'house-access', path: '/house?tab=access' },
    { id: 'house-onetime', path: '/house?tab=onetime' },
    { id: 'house-pending', path: '/house?tab=pending' },
    { id: 'house-print', path: '/house/print' },
    { id: 'people', path: '/people' },
    { id: 'people-coowners', path: '/people?tab=coowners' },
    { id: 'people-invite', path: '/people?invite=1' },
    { id: 'inbox', path: '/messages' },
    { id: 'thread', path: `/messages/${thread}` },
    { id: 'propose', path: `/propose/${thread}` },
    { id: 'wallet', path: '/wallet' },
    { id: 'schedule', path: '/schedule' },
    { id: 'settings', path: '/settings' },
    { id: 'notifications', path: '/notifications' },
    { id: 'profile', path: '/profile' },
    { id: 'household', path: '/household' },
    { id: 'home-profile', path: '/home-profile' },
    { id: 'photo', path: '/photo' },
    { id: 'invite-hub', path: '/invite-hub' },
    { id: 'invite-qr', path: `/invite-qr?sp=${sp}` },
    { id: 'scan', path: '/scan' },
    { id: 'visibility', path: '/visibility' },
    { id: 'vendor-pass', path: '/vendor-pass' },
    { id: 'emergency', path: '/emergency' },
    { id: 'note-new', path: '/knowledge/new' },
    { id: 'note-once', path: '/knowledge/new?once=1' },
    { id: 'note-dictate', path: '/knowledge/dictate' },
    { id: 'note-detail', path: `/knowledge/${note}` },
    { id: 'proposals', path: '/knowledge/proposals' },
    { id: 'search', path: '/search' },
    { id: 'provider-new', path: '/providers/new' },
    { id: 'provider-detail', path: `/providers/${sp}` },
    { id: 'provider-edit', path: `/providers/${sp}/edit` },
    { id: 'provider-remove', path: `/providers/${sp}/remove` },
    { id: 'join-requests', path: '/join-requests' },
    { id: 'backup', path: '/backup' },
    { id: 'feedback', path: '/feedback' },
    { id: 'notify-settings', path: '/notify-settings' },
    { id: 'referrals', path: '/referrals' },
    { id: 'annotate', path: '/annotate' },
    { id: 'walkthrough', path: '/walkthrough' },
    { id: 'voice-message', path: '/voice-message' },
    { id: 'confirm-visit', path: '/confirm-visit' },
    { id: 'reschedule', path: '/reschedule' },
    { id: 'cancel-visit', path: '/cancel-visit' },
    { id: 'clock-out', path: '/clock-out' },
    { id: 'invoice-draft', path: '/invoice-draft' },
    { id: 'receipt-scan', path: '/receipt-scan' },
    { id: 'payout-gate', path: '/payout-gate' },
    { id: 'invoice-push', path: '/invoice-push' },
    { id: 'cancel-fee', path: '/cancel-fee' },
    { id: 'add-home', path: '/add-home' },
    { id: 'packet', path: '/packet/cleaner' },
    { id: 'visit-detail', path: `/visits/${visit}` },
    { id: 'book', path: `/book/${sp}` },
    { id: 'invoice-detail', path: `/invoice/${invoice}` },
    { id: 'invoice-pay', path: `/invoice/${invoice}/pay` },
    { id: 'invoice-paid', path: `/invoice/${invoice}/paid` },
  ];
}

function providerRoutes() {
  const visit = seed.visitId;
  const thread = seed.threadId;
  const invoice = seed.invoiceId;
  return [
    { id: 'today', path: '/sp' },
    { id: 'schedule', path: '/sp/schedule' },
    { id: 'homes', path: '/sp/homes' },
    { id: 'client', path: '/sp/clients/self' },
    { id: 'wallet', path: '/sp/payments' },
    { id: 'profile', path: '/sp/profile' },
    { id: 'inbox', path: '/messages' },
    { id: 'thread', path: `/messages/${thread}` },
    { id: 'visit', path: `/visits/${visit}` },
    { id: 'settings', path: '/settings' },
    { id: 'notifications', path: '/notifications' },
    { id: 'scan', path: '/scan' },
    { id: 'emergency', path: '/emergency' },
    { id: 'receipt-scan', path: '/receipt-scan' },
    { id: 'clock-out', path: '/clock-out' },
    { id: 'invoice-draft', path: '/invoice-draft' },
    { id: 'payout-gate', path: '/payout-gate' },
    { id: 'invoice-push', path: '/invoice-push' },
    { id: 'invoice-detail', path: `/invoice/${invoice}` },
    { id: 'note-detail', path: `/knowledge/${seed.noteId}` },
    { id: 'house', path: '/house' },
  ];
}

async function injectSafeArea(page) {
  await page.addStyleTag({
    content: `
      html { padding: 59px 0 34px 0 !important; }
      :root { --safe-top: 59px; --safe-bottom: 34px; }
    `,
  }).catch(() => undefined);
}

async function waitApp(page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(700);
  await page.locator('.skeleton').first().waitFor({ state: 'hidden', timeout: 4000 }).catch(() => undefined);
}

async function measure(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const doc = document.documentElement;
    const body = document.body;
    const scrollWidth = Math.max(doc.scrollWidth, body.scrollWidth);
    const clientWidth = doc.clientWidth;
    const spills = [];
    const contained = [];
    const nodes = [...document.querySelectorAll('body *')];
    const visible = (el) => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return false;
      if (rect.bottom < 0 || rect.top > vh) return false;
      return true;
    };
    const overflowParent = (el) => {
      let node = el.parentElement;
      while (node && node !== document.body) {
        const style = getComputedStyle(node);
        const ox = style.overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') {
          return { node, overflowX: ox, rect: node.getBoundingClientRect() };
        }
        node = node.parentElement;
      }
      return null;
    };
    for (const el of nodes) {
      if (!visible(el)) continue;
      const rect = el.getBoundingClientRect();
      const overflowRight = rect.right - vw;
      const overflowLeft = 0 - rect.left;
      if (overflowRight <= 1 && overflowLeft <= 1) continue;
      const parent = overflowParent(el);
      const parentInView = parent && parent.rect.left >= -1 && parent.rect.right <= vw + 1;
      const item = {
        tag: el.tagName.toLowerCase(),
        className: String(el.className || '').slice(0, 120),
        id: el.id || '',
        text: (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        left: Math.round(rect.left * 10) / 10,
        right: Math.round(rect.right * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        overflowRight: Math.round(Math.max(0, overflowRight) * 10) / 10,
        overflowLeft: Math.round(Math.max(0, overflowLeft) * 10) / 10,
        parentOverflow: parent?.overflowX ?? null,
        parentClass: parent ? String(parent.node.className || '').slice(0, 80) : null,
      };
      if (parent && parentInView && (parent.overflowX === 'auto' || parent.overflowX === 'scroll')) contained.push(item);
      else spills.push(item);
    }
    const unique = (rows) => {
      const seen = new Set();
      return rows.filter((row) => {
        const key = `${row.tag}|${row.className}|${row.text}|${row.right}|${row.left}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 25);
    };
    return {
      vw,
      vh,
      scrollWidth,
      clientWidth,
      docOverflow: scrollWidth > clientWidth + 1,
      spills: unique(spills),
      contained: unique(contained),
    };
  });
}

async function checkDayStrip(page) {
  const week = page.locator('.week').first();
  if (!(await week.count())) return null;
  const before = await page.evaluate(() => {
    const strip = document.querySelector('.week');
    if (!strip) return null;
    const days = [...strip.querySelectorAll('.day-col')];
    const vw = window.innerWidth;
    return {
      dayCount: days.length,
      strip: strip.getBoundingClientRect(),
      lastRight: days.at(-1)?.getBoundingClientRect().right ?? null,
      overflowingDays: days.filter((day) => day.getBoundingClientRect().right > vw + 1).length,
    };
  });
  await week.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await page.waitForTimeout(250);
  const after = await page.evaluate(() => {
    const strip = document.querySelector('.week');
    if (!strip) return null;
    const days = [...strip.querySelectorAll('.day-col')];
    const last = days.at(-1);
    const vw = window.innerWidth;
    const lastRect = last?.getBoundingClientRect();
    const stripRect = strip.getBoundingClientRect();
    const clipped = last
      ? lastRect.left < stripRect.left - 1 || lastRect.right > stripRect.right + 1 || lastRect.right > vw + 1 || lastRect.left < -1
      : true;
    return {
      scrollLeft: strip.scrollLeft,
      scrollWidth: strip.scrollWidth,
      clientWidth: strip.clientWidth,
      lastLeft: lastRect ? Math.round(lastRect.left * 10) / 10 : null,
      lastRight: lastRect ? Math.round(lastRect.right * 10) / 10 : null,
      lastFullyVisible: Boolean(lastRect && lastRect.left >= -1 && lastRect.right <= vw + 1 && !clipped),
    };
  });
  await week.evaluate((el) => {
    el.scrollLeft = 0;
  });
  return { before, after };
}

async function checkMap(page) {
  const frame = page.locator('.map-frame').first();
  if (!(await frame.count())) return null;
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const map = document.querySelector('.map-frame');
    if (!map) return null;
    const vw = window.innerWidth;
    const mapRect = map.getBoundingClientRect();
    const tiles = [...document.querySelectorAll('.leaflet-tile, .leaflet-tile-container, img.leaflet-tile')];
    const tileBoxes = tiles.map((tile) => {
      const rect = tile.getBoundingClientRect();
      return { className: String(tile.className).slice(0, 80), left: rect.left, right: rect.right, width: rect.width };
    });
    const tilesPastViewport = tileBoxes.filter((tile) => tile.right > vw + 1 || tile.left < -1);
    const tilesPastMap = tileBoxes.filter((tile) => tile.right > mapRect.right + 1 || tile.left < mapRect.left - 1);
    return {
      mapLeft: Math.round(mapRect.left * 10) / 10,
      mapRight: Math.round(mapRect.right * 10) / 10,
      mapInView: mapRect.left >= -1 && mapRect.right <= vw + 1,
      tileCount: tiles.length,
      tilesPastViewport: tilesPastViewport.length,
      tilesPastMap: tilesPastMap.length,
      worstTileRight: tileBoxes.reduce((max, tile) => Math.max(max, tile.right), 0),
      overflow: getComputedStyle(map).overflow,
    };
  });
}

async function checkNamedButtons(page, names) {
  const found = [];
  for (const name of names) {
    const button = page.getByRole('button', { name, exact: true });
    const count = await button.count();
    for (let i = 0; i < count; i += 1) {
      const box = await button.nth(i).boundingBox();
      const vw = page.viewportSize()?.width ?? 0;
      found.push({
        name,
        visible: Boolean(box),
        left: box ? Math.round(box.x * 10) / 10 : null,
        right: box ? Math.round((box.x + box.width) * 10) / 10 : null,
        fits: Boolean(box && box.x >= -1 && box.x + box.width <= vw + 1),
      });
    }
  }
  return found;
}

async function applySignedOutSetup(page, setup) {
  await page.goto(BASE);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(BASE);
  await waitApp(page);
  if (!setup || setup === 'welcome') return;
  if (setup === 'role') {
    await page.getByRole('button', { name: 'Create new account' }).click();
    await waitApp(page);
    return;
  }
  if (setup === 'signup-owner') {
    await page.getByRole('button', { name: 'Create new account' }).click();
    await page.getByRole('button', { name: /Homeowner \/ Head of House/ }).click();
    await page.getByRole('button', { name: /Continue as Homeowner/ }).click();
    await waitApp(page);
    return;
  }
  if (setup === 'signup-provider') {
    await page.getByRole('button', { name: 'Create new account' }).click();
    await page.getByRole('button', { name: /Service Provider/ }).click();
    await page.getByRole('button', { name: /Continue as Provider/ }).click();
    await waitApp(page);
    return;
  }
  if (setup === 'signin' || setup === 'signin-password') {
    await page.getByRole('button', { name: 'Sign in' }).click();
    await waitApp(page);
    if (setup === 'signin-password') {
      await page.getByRole('button', { name: 'Use a password' }).click();
      await waitApp(page);
    }
  }
}

async function login(page, email) {
  await page.goto(BASE);
  await waitApp(page);
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(BASE);
  await waitApp(page);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await waitApp(page);
  await page.getByRole('button', { name: 'Use a password' }).click();
  await page.locator('input[type="email"]').fill(email);
  await page.getByTestId('password-input').fill(creds.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(2800);
  await waitApp(page);
}

async function saveShot(page, engine, width, persona, routeId) {
  const dir = join(ROOT, 'screenshots', engine, String(width));
  mkdirSync(dir, { recursive: true });
  const file = `${persona}-${routeId}.png`;
  await page.screenshot({ path: join(dir, file), fullPage: false });
  return `screenshots/${engine}/${width}/${file}`;
}

async function runPersona(browser, engine, persona, email, routes) {
  const results = [];
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: IPHONE_UA,
    deviceScaleFactor: engine.scale,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  if (email) await login(page, email);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHTS[width] });
    for (const route of routes) {
      try {
      if (persona === 'signed-out') await applySignedOutSetup(page, route.setup);
      else {
        await page.goto(hash(route.path));
        await waitApp(page);
      }
      if (persona === 'signed-out' && route.path !== '/') {
        await page.goto(hash(route.path));
        await waitApp(page);
      }
      await injectSafeArea(page);
      if (route.id === 'today' && persona === 'provider') await page.waitForTimeout(1000);
      if (route.id === 'today' && persona === 'provider') {
        const running = page.getByRole('button', { name: 'Running low' });
        // measured separately below
      }
      const metrics = await measure(page);
      const dayStrip = ['book', 'schedule'].includes(route.id) ? await checkDayStrip(page) : null;
      const map = persona === 'provider' && route.id === 'today' ? await checkMap(page) : null;
      const buttons =
        route.id === 'people-coowners'
          ? await checkNamedButtons(page, persona === 'owner' ? ['Remove'] : persona === 'co-owner' ? ['Leave home'] : ['Remove', 'Leave home'])
          : route.id === 'signin-password' || route.id === 'reset-password' || route.id === 'set-password'
            ? await checkNamedButtons(page, ['Show', 'Hide'])
            : [];
      let shot = null;
      const dayProblem = dayStrip && dayStrip.after && !dayStrip.after.lastFullyVisible;
      const mapProblem = map && (!map.mapInView || (map.tilesPastViewport > 0 && map.overflow !== 'hidden' && map.overflow !== 'clip'));
      const buttonProblem = buttons.some((row) => row.visible && !row.fits);
      if (metrics.spills.length || metrics.docOverflow || dayProblem || mapProblem || buttonProblem) {
        shot = await saveShot(page, engine.name, width, persona, route.id);
      }
      results.push({
        engine: engine.name,
        width,
        persona,
        route: route.id,
        path: route.path,
        ...metrics,
        dayStrip,
        map,
        buttons,
        shot,
      });
      if (persona === 'provider' && route.id === 'today') {
        const running = page.getByRole('button', { name: 'Running low' });
        if (await running.count()) {
          await running.click();
          await page.waitForTimeout(500);
          await injectSafeArea(page);
          const sheet = await measure(page);
          const sheetMap = await checkMap(page);
          let sheetShot = null;
          if (sheet.spills.length || sheet.docOverflow) {
            sheetShot = await saveShot(page, engine.name, width, persona, 'running-low');
          }
          results.push({
            engine: engine.name,
            width,
            persona,
            route: 'running-low',
            path: '/sp',
            ...sheet,
            dayStrip: null,
            map: sheetMap,
            buttons: [],
            shot: sheetShot,
          });
          await page.keyboard.press('Escape').catch(() => undefined);
          const close = page.getByRole('button', { name: /Close|Cancel/ });
          if (await close.count()) await close.first().click().catch(() => undefined);
        }
      }
      } catch (error) {
        log('route failed', engine.name, persona, width, route.id, String(error));
        results.push({
          engine: engine.name,
          width,
          persona,
          route: route.id,
          path: route.path,
          error: String(error),
          vw: width,
          vh: HEIGHTS[width],
          scrollWidth: 0,
          clientWidth: width,
          docOverflow: false,
          spills: [],
          contained: [],
          dayStrip: null,
          map: null,
          buttons: [],
          shot: null,
        });
      }
    }
    log(engine.name, persona, width, 'done', results.filter((row) => row.width === width && (row.spills.length || row.docOverflow)).length, 'spill rows');
  }
  await context.close();
  return results;
}

const all = [];
for (const engine of engines) {
  log('launch', engine.name);
  const browser = await engine.launcher.launch({ headless: true });
  all.push(...(await runPersona(browser, engine, 'signed-out', null, signedOutRoutes)));
  all.push(...(await runPersona(browser, engine, 'owner', creds.owner, ownerRoutes())));
  all.push(...(await runPersona(browser, engine, 'co-owner', creds.coowner, ownerRoutes())));
  all.push(...(await runPersona(browser, engine, 'provider', creds.provider, providerRoutes())));
  await browser.close();
  mkdirSync(join(ROOT, 'results'), { recursive: true });
  writeFileSync(join(ROOT, 'results', `${engine.name}-all.json`), JSON.stringify(all.filter((row) => row.engine === engine.name), null, 2));
}

mkdirSync(join(ROOT, 'results'), { recursive: true });
writeFileSync(join(ROOT, 'results', 'all.json'), JSON.stringify(all, null, 2));
const spillRows = all.filter((row) => row.spills.length || row.docOverflow);
log('TOTAL', all.length, 'measurements', spillRows.length, 'with spills or doc overflow');
