import { applyVisualViewportVars } from './visualViewport';

/** Keep the phone tab bar on the bottom edge of the visible screen. */
export function navBottomOffset(input: {
  innerHeight: number;
  visualHeight: number;
  visualOffsetTop: number;
}): number {
  return Math.max(0, Math.round(input.innerHeight - input.visualOffsetTop - input.visualHeight));
}

function phoneNav(): HTMLElement | null {
  if (typeof window === 'undefined' || window.innerWidth > 959) return null;
  const nav = document.querySelector('.bottom-nav');
  if (!(nav instanceof HTMLElement)) return null;
  const style = getComputedStyle(nav);
  if (style.display === 'none' || style.visibility === 'hidden') return null;
  return nav;
}

export function syncBottomNavPin(): void {
  const root = document.documentElement;
  const nav = phoneNav();
  if (window.innerWidth <= 959) applyVisualViewportVars(root);
  else {
    root.style.removeProperty('--app-height');
    root.style.removeProperty('--vv-top');
    root.style.removeProperty('--vv-height');
    root.style.removeProperty('--keyboard');
    root.classList.remove('keyboard-open');
  }
  if (!nav) {
    root.style.removeProperty('--bottom-nav-space');
    root.style.removeProperty('--nav-bottom-offset');
    return;
  }
  const viewport = window.visualViewport;
  const offset = navBottomOffset({
    innerHeight: window.innerHeight,
    visualHeight: viewport?.height ?? window.innerHeight,
    visualOffsetTop: viewport?.offsetTop ?? 0,
  });
  root.style.setProperty('--nav-bottom-offset', `${offset}px`);
  root.style.setProperty('--bottom-nav-space', `${Math.ceil(nav.getBoundingClientRect().height)}px`);
}

function lockPhoneDocumentScroll(): void {
  if (window.innerWidth > 959) return;
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
}

export function pinBottomNav(): void {
  const sync = () => {
    lockPhoneDocumentScroll();
    syncBottomNavPin();
  };
  sync();
  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  window.addEventListener('scroll', lockPhoneDocumentScroll, { passive: true });
  window.visualViewport?.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('scroll', sync);
  const nav = document.querySelector('.bottom-nav');
  if (nav && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(sync).observe(nav);
  }
  const root = document.getElementById('root');
  if (root && typeof MutationObserver !== 'undefined') {
    new MutationObserver(sync).observe(root, { childList: true, subtree: true });
  }
}
