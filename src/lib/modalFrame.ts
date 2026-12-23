/** Phones get a bottom sheet fitted to the visible screen. Wider windows get a centered dialog. */
export const MODAL_DESKTOP_MIN = 700;

export function visibleNavInset(): number {
  if (typeof document === 'undefined') return 0;
  const nav = document.querySelector('.bottom-nav');
  if (!(nav instanceof HTMLElement)) return 0;
  const style = getComputedStyle(nav);
  if (style.display === 'none' || style.visibility === 'hidden') return 0;
  return Math.max(0, Math.round(nav.getBoundingClientRect().height));
}

export function modalFrame(input: {
  width: number;
  visualHeight: number;
  visualOffsetTop: number;
  navInset?: number;
}): { layout: 'sheet' | 'dialog'; top: number; height: number } {
  if (input.width >= MODAL_DESKTOP_MIN) return { layout: 'dialog', top: 0, height: 0 };
  return {
    layout: 'sheet',
    top: Math.max(0, input.visualOffsetTop),
    height: Math.max(0, input.visualHeight - Math.max(0, input.navInset ?? 0)),
  };
}
