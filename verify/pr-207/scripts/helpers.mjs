import { chromium, webkit } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

export const BASE = process.env.HB_BASE || 'http://127.0.0.1:4173/homebook-prototype/';
export const ARTIFACTS = process.env.HB_ARTIFACTS || '/opt/cursor/artifacts/verify-pr-207';
export const RESULTS = process.env.HB_RESULTS || '/agent/repos/homebook-prototype/verify/pr-207/results.json';

fs.mkdirSync(ARTIFACTS, { recursive: true });

export function loadResults() {
  try {
    return JSON.parse(fs.readFileSync(RESULTS, 'utf8'));
  } catch {
    return { items: {}, overflow: [], notes: [], shots: [] };
  }
}

export function saveResults(results) {
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true });
  fs.writeFileSync(RESULTS, JSON.stringify(results, null, 2));
}

export function record(id, patch) {
  const results = loadResults();
  results.items[id] = { ...(results.items[id] || {}), ...patch, updatedAt: new Date().toISOString() };
  saveResults(results);
  return results.items[id];
}

export async function shot(page, name) {
  const file = path.join(ARTIFACTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  const results = loadResults();
  results.shots = results.shots || [];
  if (!results.shots.includes(name)) results.shots.push(name);
  saveResults(results);
  return file;
}

export async function launch(browserName = 'chromium') {
  const launcher = browserName === 'webkit' ? webkit : chromium;
  const browser = await launcher.launch({
    headless: true,
    args: browserName === 'chromium' ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] : [],
  });
  return browser;
}

export async function newPhone(browser, width = 390, height = 844) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    permissions: ['camera', 'microphone'],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  return { context, page };
}

export async function gotoHash(page, hash = '/') {
  const clean = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  await page.goto(`${BASE}${clean}`, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
}

export async function gotoHashLive(page, hash = '/') {
  const clean = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? hash : `/${hash}`}`;
  await page.evaluate((next) => {
    window.location.hash = next;
  }, clean);
  await page.waitForTimeout(700);
}

export async function openInboxThread(page, label) {
  await gotoHash(page, '/messages');
  await page.waitForTimeout(600);
  const row = page.locator('a.v3-inbox-row').filter({ hasText: label }).first();
  await row.click();
  await page.waitForTimeout(800);
}

export async function visibleText(page) {
  return (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim();
}

export async function measureOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    const clientWidth = doc.clientWidth;
    const scrollWidth = Math.max(doc.scrollWidth, body.scrollWidth);
    const vw = window.innerWidth;
    const offenders = [];
    const nodes = Array.from(document.querySelectorAll('body *'));
    for (const el of nodes) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const overflowRight = rect.right - vw;
      const overflowLeft = 0 - rect.left;
      if (overflowRight > 1 || overflowLeft > 1) {
        offenders.push({
          tag: el.tagName.toLowerCase(),
          className: String(el.className || '').slice(0, 80),
          text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          width: Math.round(rect.width),
          overflowRight: Math.round(overflowRight * 10) / 10,
          overflowLeft: Math.round(overflowLeft * 10) / 10,
        });
      }
    }
    offenders.sort((a, b) => Math.max(b.overflowRight, b.overflowLeft) - Math.max(a.overflowRight, a.overflowLeft));
    return {
      clientWidth,
      scrollWidth,
      innerWidth: vw,
      docOverflow: scrollWidth - clientWidth,
      offenderCount: offenders.length,
      offenders: offenders.slice(0, 12),
    };
  });
  const results = loadResults();
  results.overflow = results.overflow || [];
  results.overflow.push({ label, ...metrics, at: new Date().toISOString() });
  saveResults(results);
  return metrics;
}

export async function signInPassword(page, email, password) {
  await gotoHash(page, '/');
  const signIn = page.getByRole('button', { name: 'Sign in' });
  if (await signIn.count()) await signIn.click();
  const usePassword = page.getByRole('button', { name: 'Use a password' });
  await usePassword.waitFor({ timeout: 10_000 });
  await usePassword.click();
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForTimeout(1500);
}

export async function openHomeIfNeeded(page, address) {
  const text = await visibleText(page);
  if (/Add your home|Home address|Open Today/i.test(text) && address) {
    const field = page.getByTestId('home-address');
    if (await field.count()) {
      await field.fill(address);
      await page.getByRole('button', { name: /Open Today/i }).click();
      await page.waitForTimeout(2500);
    }
  }
}

export function creds() {
  return JSON.parse(fs.readFileSync('/tmp/hb207-accounts.json', 'utf8'));
}
