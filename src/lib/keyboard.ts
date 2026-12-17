function focusedField(): HTMLElement | null {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    if (el.disabled || el.type === 'hidden') return null;
    return el;
  }
  return null;
}

/**
 * A field that is already on screen, or too tall to fit above the keyboard, must not be
 * scrolled. iOS plays a haptic on each programmatic scroll while the keyboard is open,
 * so a field that can never sit fully inside the band would buzz for as long as it is focused.
 */
export function shouldScrollField(
  rect: { top: number; bottom: number },
  limitTop: number,
  limitBottom: number,
): boolean {
  const room = limitBottom - limitTop;
  if (room < 80) return false;
  const height = rect.bottom - rect.top;
  if (height <= 0 || height > room - 16) return false;
  const slack = 12;
  return rect.top < limitTop - slack || rect.bottom > limitBottom + slack;
}

/** Feedback fields sit in a sheet already fitted to the visible screen. */
export function fieldShouldMove(input: {
  inFeedback: boolean;
  rect: { top: number; bottom: number };
  limitTop: number;
  limitBottom: number;
}): boolean {
  if (input.inFeedback) return false;
  return shouldScrollField(input.rect, input.limitTop, input.limitBottom);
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
  if (!fieldShouldMove({ inFeedback: Boolean(el.closest('.app-feedback')), rect, limitTop: top, limitBottom: limit })) return;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function watchKeyboard(): void {
  const viewport = window.visualViewport;
  let lastKeyboard = -1;
  const applyInset = (place: boolean) => {
    if (!viewport) return;
    const keyboard = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
    // Scrolling the visual viewport while typing changes this number by a few pixels.
    // Rewriting page padding on each of those events makes iOS buzz the keyboard.
    if (Math.abs(keyboard - lastKeyboard) >= 40 || lastKeyboard < 0) {
      lastKeyboard = keyboard;
      document.documentElement.style.setProperty('--keyboard', `${keyboard}px`);
      document.documentElement.classList.toggle('keyboard-open', keyboard > 80);
    }
    if (place) placeFocusedField();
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
  viewport?.addEventListener('resize', () => applyInset(true));
  // Scroll fires on every caret move. Do not scroll the field again from here.
  viewport?.addEventListener('scroll', () => applyInset(false));
  applyInset(false);
}
