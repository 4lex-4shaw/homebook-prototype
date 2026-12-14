function focusedField(): HTMLElement | null {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.disabled || el.type === 'hidden') return null;
    return el;
  }
  return null;
}

function placeFocusedField() {
  const el = focusedField();
  if (!el) return;
  const viewport = window.visualViewport;
  const rect = el.getBoundingClientRect();
  const top = (viewport?.offsetTop ?? 0) + 12;
  const viewBottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
  const nav = document.querySelector('.bottom-nav');
  const navTop =
    nav instanceof HTMLElement && getComputedStyle(nav).display !== 'none' ? nav.getBoundingClientRect().top : viewBottom;
  const limit = Math.min(viewBottom, navTop) - 8;
  if (rect.top < top || rect.bottom > limit) el.scrollIntoView({ block: 'center', inline: 'nearest' });
}

export function watchKeyboard(): void {
  const viewport = window.visualViewport;
  const applyInset = () => {
    if (!viewport) return;
    const keyboard = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
    document.documentElement.style.setProperty('--keyboard', `${keyboard}px`);
    document.documentElement.classList.toggle('keyboard-open', keyboard > 80);
    placeFocusedField();
  };
  document.addEventListener('focusin', () => {
    window.setTimeout(placeFocusedField, 60);
    window.setTimeout(placeFocusedField, 350);
  });
  viewport?.addEventListener('resize', applyInset);
  viewport?.addEventListener('scroll', applyInset);
  applyInset();
}
