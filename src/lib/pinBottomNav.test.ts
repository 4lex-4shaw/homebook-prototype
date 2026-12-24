import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chromium } from 'playwright';
import { navBottomOffset } from './pinBottomNav';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

describe('phone bottom navbar pin', () => {
  it('keeps the tab bar on the visual viewport bottom when the browser chrome shifts', () => {
    expect(navBottomOffset({ innerHeight: 844, visualHeight: 844, visualOffsetTop: 0 })).toBe(0);
    expect(navBottomOffset({ innerHeight: 844, visualHeight: 780, visualOffsetTop: 0 })).toBe(64);
    expect(navBottomOffset({ innerHeight: 844, visualHeight: 700, visualOffsetTop: 40 })).toBe(104);
  });

  it('locks the phone document and pins the tab bar to the screen bottom', () => {
    expect(css).toContain('html, body, #root {\n    height: var(--app-height, 100dvh);');
    expect(css).toContain('html { padding: 0; }');
    expect(css).toContain('bottom: var(--nav-bottom-offset, 0px);');
    expect(css).not.toMatch(/\.app \.bottom-nav \{\n    position: relative;/);
  });

  it('keeps the navbar at the viewport bottom after the page and content scroll', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await page.setContent(`<!doctype html>
        <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
            <style>
              /* Stand-in for iPhone safe-area insets, which desktop engines report as 0. */
              html { padding: 47px 0 34px 0; }
              ${css}
            </style>
          </head>
          <body>
            <div id="root">
              <div class="app app-customer signed-out-app">
                <main class="signed-out-main">
                  <div style="height: 1800px; padding: 16px;">Long welcome content</div>
                  <p id="end">End of welcome</p>
                </main>
                <nav class="bottom-nav" aria-label="Primary">
                  <a class="bn-link" href="#/">Today</a>
                  <a class="bn-link" href="#/house">Homebook</a>
                  <a class="bn-link" href="#/people">People</a>
                  <a class="bn-link" href="#/messages">Messages</a>
                  <a class="bn-link" href="#/wallet">Wallet</a>
                </nav>
              </div>
            </div>
          </body>
          <script>
            window.addEventListener('scroll', () => {
              if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
            }, { passive: true });
          </script>
        </html>`);

      const read = async () =>
        page.evaluate(() => {
          const nav = document.querySelector('.bottom-nav');
          const end = document.querySelector('#end');
          const main = document.querySelector('.signed-out-main');
          const navRect = nav!.getBoundingClientRect();
          const endRect = end!.getBoundingClientRect();
          return {
            navBottom: navRect.bottom,
            navPosition: getComputedStyle(nav!).position,
            innerHeight: window.innerHeight,
            scrollY: window.scrollY,
            htmlScrollHeight: document.documentElement.scrollHeight,
            htmlClientHeight: document.documentElement.clientHeight,
            htmlPaddingTop: getComputedStyle(document.documentElement).paddingTop,
            endBottom: endRect.bottom,
            navTop: navRect.top,
            mainScrollTop: main!.scrollTop,
          };
        });

      const before = await read();
      expect(before.navPosition).toBe('fixed');
      expect(before.htmlPaddingTop).toBe('0px');
      expect(before.htmlScrollHeight).toBeLessThanOrEqual(before.htmlClientHeight + 1);
      expect(Math.abs(before.navBottom - before.innerHeight)).toBeLessThanOrEqual(1);

      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const main = document.querySelector('.signed-out-main');
        if (main) main.scrollTop = main.scrollHeight;
      });
      await page.waitForTimeout(50);
      const after = await read();
      expect(after.scrollY).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 80));
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect(after.mainScrollTop).toBeGreaterThan(0);
      expect(Math.abs(after.navBottom - after.innerHeight)).toBeLessThanOrEqual(1);
      expect(after.endBottom).toBeLessThanOrEqual(after.navTop + 1);
    } finally {
      await browser.close();
    }
  }, 30_000);
});
