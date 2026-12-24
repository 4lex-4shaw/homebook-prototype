import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chromium } from 'playwright';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const keyboardSrc = readFileSync(new URL('./keyboard.ts', import.meta.url), 'utf8');

describe('phone keyboard visibility', () => {
  it('sizes the phone shell to the visible screen and keeps fields clear of the keyboard', () => {
    expect(css).toContain('height: var(--app-height, 100dvh);');
    expect(css).toContain('top: var(--vv-top, 0px);');
    expect(css).toContain('.v3-thread-page, .v3-approve-page, .v3-voice-page {\n    min-height: 100%;');
    expect(keyboardSrc).toContain('revealFocusedField');
    expect(keyboardSrc).toContain('applyVisualViewportVars');
  });

  it('keeps a bottom field above a shrunken visual viewport', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await page.setContent(`<!doctype html>
        <html>
          <head>
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
            <style>
              ${css}
              #kb { position: fixed; left: 0; right: 0; bottom: 0; height: 336px; background: #222; }
            </style>
          </head>
          <body>
            <div id="root">
              <div class="app">
                <div class="shell-main">
                  <main class="main">
                    <div style="height: 640px">Rooms</div>
                    <form class="add-room-row" data-testid="add-room">
                      <input name="room" aria-label="Room name" />
                    </form>
                  </main>
                </div>
                <nav class="bottom-nav" aria-label="Primary">
                  <a class="bn-link" href="#/">Today</a>
                </nav>
              </div>
            </div>
            <div id="kb" hidden></div>
          </body>
        </html>`);

      await page.evaluate(() => {
        const root = document.documentElement;
        const apply = (keyboard: number) => {
          const height = window.innerHeight - keyboard;
          root.style.setProperty('--app-height', `${height}px`);
          root.style.setProperty('--vv-top', '0px');
          root.style.setProperty('--vv-height', `${height}px`);
          root.style.setProperty('--keyboard', `${keyboard}px`);
          root.style.setProperty('--nav-bottom-offset', `${keyboard}px`);
          root.style.setProperty('--bottom-nav-space', '81px');
          root.classList.toggle('keyboard-open', keyboard > 80);
        };
        apply(0);
        const input = document.querySelector('input');
        input?.focus();
        const main = document.querySelector('.main');
        if (main) main.scrollTop = main.scrollHeight;
        apply(336);
        if (main) main.scrollTop = main.scrollHeight;
        const field = input!.getBoundingClientRect();
        const nav = document.querySelector('.bottom-nav')!.getBoundingClientRect();
        (window as unknown as { __measure: unknown }).__measure = {
          fieldBottom: field.bottom,
          navTop: nav.top,
          visibleBottom: window.innerHeight - 336,
          appHeight: getComputedStyle(document.querySelector('.app')!).height,
        };
      });

      const measured = await page.evaluate(() => (window as unknown as { __measure: {
        fieldBottom: number;
        navTop: number;
        visibleBottom: number;
        appHeight: string;
      } }).__measure);
      expect(measured.appHeight).toBe('508px');
      expect(measured.fieldBottom).toBeLessThanOrEqual(measured.navTop + 1);
      expect(measured.fieldBottom).toBeLessThanOrEqual(measured.visibleBottom + 1);
    } finally {
      await browser.close();
    }
  }, 30_000);
});
