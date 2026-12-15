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
  let holdUntil = 0;
  const markFocused = () => {
    const typing = (!!focusedField() || performance.now() < holdUntil) && window.innerWidth <= 800;
    document.documentElement.classList.toggle('field-focused', typing);
  };
  document.addEventListener('focusin', () => {
    markFocused();
    window.setTimeout(placeFocusedField, 60);
    window.setTimeout(placeFocusedField, 350);
  });
  document.addEventListener('focusout', () => {
    window.setTimeout(markFocused, 0);
  });
  document.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('button, a, .form-actions')) {
      // Keep a bar that is already pinned until the click lands. Turning the pin on
      // here would move the button before the click, and the tap would miss.
      if (document.documentElement.classList.contains('field-focused') || focusedField()) {
        holdUntil = performance.now() + 500;
        markFocused();
        window.setTimeout(markFocused, 520);
      }
      return;
    }
    if (target.closest('input, textarea, select, button, a, label')) return;
    const field = document.activeElement;
    if (field instanceof HTMLElement) field.blur();
  });
  document.addEventListener('pointerup', () => {
    window.setTimeout(markFocused, 520);
  });
  viewport?.addEventListener('resize', applyInset);
  viewport?.addEventListener('scroll', applyInset);
  applyInset();
}
