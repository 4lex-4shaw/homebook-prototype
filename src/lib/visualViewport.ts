/** Visible phone screen, including when the software keyboard shrinks it. */
export function visualViewportBox(input?: {
  innerHeight?: number;
  visualHeight?: number;
  visualOffsetTop?: number;
}): { top: number; height: number; keyboard: number } {
  const innerHeight = input?.innerHeight ?? (typeof window === 'undefined' ? 0 : window.innerHeight);
  const visualHeight = input?.visualHeight ?? (typeof window === 'undefined' ? innerHeight : (window.visualViewport?.height ?? innerHeight));
  const top = Math.max(0, input?.visualOffsetTop ?? (typeof window === 'undefined' ? 0 : (window.visualViewport?.offsetTop ?? 0)));
  const height = Math.max(0, visualHeight);
  return {
    top,
    height,
    keyboard: Math.max(0, Math.round(innerHeight - top - height)),
  };
}

export function applyVisualViewportVars(root: HTMLElement = document.documentElement): { top: number; height: number; keyboard: number } {
  const box = visualViewportBox();
  if (typeof window !== 'undefined' && window.innerWidth > 959) {
    root.style.removeProperty('--vv-top');
    root.style.removeProperty('--vv-height');
    root.style.removeProperty('--app-height');
    root.style.removeProperty('--keyboard');
    root.classList.remove('keyboard-open');
    return box;
  }
  root.style.setProperty('--vv-top', `${Math.round(box.top)}px`);
  root.style.setProperty('--vv-height', `${Math.round(box.height)}px`);
  root.style.setProperty('--app-height', `${Math.round(box.height)}px`);
  root.style.setProperty('--keyboard', `${box.keyboard}px`);
  root.classList.toggle('keyboard-open', box.keyboard > 80);
  return box;
}
