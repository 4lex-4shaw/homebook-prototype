import { applyVisualViewportVars, visualViewportBox } from './visualViewport';

const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

function isEditableField(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.type === 'hidden' || el.type === 'file' || el.type === 'button' || el.type === 'submit' || el.type === 'reset' || el.type === 'checkbox' || el.type === 'radio') {
      return false;
    }
    return true;
  }
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return !el.disabled;
  return el.isContentEditable;
}

function focusedField(): HTMLElement | null {
  const el = document.activeElement;
  return isEditableField(el) ? el : null;
}

function visibleBand(): { top: number; bottom: number } {
  const box = visualViewportBox();
  const top = box.top + 8;
  let bottom = box.top + box.height - 8;
  const nav = document.querySelector('.bottom-nav');
  if (nav instanceof HTMLElement) {
    const style = getComputedStyle(nav);
    if (style.display !== 'none' && style.visibility !== 'hidden') {
      bottom = Math.min(bottom, nav.getBoundingClientRect().top - 8);
    }
  }
  return { top, bottom: Math.max(top + 24, bottom) };
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = getComputedStyle(node);
    const canScroll = /(auto|scroll|overlay)/.test(style.overflowY) || /(auto|scroll|overlay)/.test(style.overflow);
    if (canScroll && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
}

function caretBand(el: HTMLElement): { top: number; bottom: number } {
  const rect = el.getBoundingClientRect();
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) {
    return { top: rect.top, bottom: rect.bottom };
  }
  const style = getComputedStyle(el);
  const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.3 || 20;
  if (el instanceof HTMLInputElement) return { top: rect.top, bottom: rect.bottom };
  const text = el.value.slice(0, el.selectionEnd ?? el.value.length);
  const lines = Math.max(1, text.split('\n').length);
  const caretBottom = Math.min(rect.bottom, rect.top + 8 + lines * line);
  return { top: Math.max(rect.top, caretBottom - line - 8), bottom: Math.min(rect.bottom, caretBottom + 4) };
}

export function fieldIsVisible(el: HTMLElement, band = visibleBand()): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.height <= 0 || rect.width <= 0) return false;
  const caret = caretBand(el);
  const fieldFits = rect.height <= band.bottom - band.top;
  if (fieldFits) return rect.top >= band.top - 1 && rect.bottom <= band.bottom + 1;
  return caret.top >= band.top - 1 && caret.bottom <= band.bottom + 1 && rect.bottom > band.top && rect.top < band.bottom;
}

export function revealFocusedField(): void {
  const el = focusedField();
  if (!el || window.innerWidth > 959) return;
  const band = visibleBand();
  if (fieldIsVisible(el, band)) return;

  const rect = el.getBoundingClientRect();
  const caret = caretBand(el);
  const fieldFits = rect.height <= band.bottom - band.top;
  let delta = 0;
  if (fieldFits) {
    if (rect.bottom > band.bottom) delta = rect.bottom - band.bottom;
    else if (rect.top < band.top) delta = rect.top - band.top;
  } else if (caret.bottom > band.bottom) {
    delta = caret.bottom - band.bottom;
  } else if (caret.top < band.top) {
    delta = caret.top - band.top;
  }

  const parent = scrollParent(el);
  if (parent && delta !== 0) {
    parent.scrollTop += delta;
  } else if (delta !== 0) {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  if (!fieldIsVisible(el, visibleBand())) {
    el.scrollIntoView({ block: fieldFits ? 'center' : 'nearest', inline: 'nearest' });
  }
}

export function watchKeyboard(): void {
  const apply = () => {
    applyVisualViewportVars();
    revealFocusedField();
  };
  let holdUntil = 0;
  const markFocused = () => {
    const typing = (!!focusedField() || performance.now() < holdUntil) && window.innerWidth <= 959;
    document.documentElement.classList.toggle('field-focused', typing);
  };
  const revealSoon = () => {
    revealFocusedField();
    window.setTimeout(revealFocusedField, 60);
    window.setTimeout(revealFocusedField, 350);
  };
  document.addEventListener('focusin', () => {
    markFocused();
    revealSoon();
  });
  document.addEventListener('focusout', () => {
    window.setTimeout(markFocused, 0);
  });
  document.addEventListener('input', () => {
    if (focusedField()) revealFocusedField();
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
    if (target.closest(`${FIELD_SELECTOR}, button, a, label`)) return;
    const field = document.activeElement;
    if (field instanceof HTMLElement) field.blur();
  });
  document.addEventListener('pointerup', () => {
    window.setTimeout(markFocused, 520);
  });
  window.visualViewport?.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
  apply();
}
