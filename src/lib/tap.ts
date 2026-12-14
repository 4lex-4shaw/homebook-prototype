const TAP_SELECTOR = 'button, a, [role="button"], summary, .chip-button, .slot, .cal-day';

export function tapTarget(node: EventTarget | null): Element | null {
  if (!(node instanceof Element)) return null;
  if (node.closest('input, textarea, select, option, [contenteditable="true"]')) return null;
  const control = node.closest(TAP_SELECTOR);
  if (!control) return null;
  if (control instanceof HTMLButtonElement && control.disabled) return null;
  if (control.getAttribute('aria-disabled') === 'true') return null;
  return control;
}

let clickUrl = '';
let last = 0;
let switchInput: HTMLInputElement | null = null;

function clickSound(): string {
  if (clickUrl) return clickUrl;
  const rate = 22050;
  const count = Math.floor(rate * 0.07);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i += 1) {
    const t = i / rate;
    const env = Math.exp(-t * 62);
    const sample = Math.sin(2 * Math.PI * 620 * t) * env * 0.72 + Math.sin(2 * Math.PI * 1240 * t) * env * 0.12;
    samples[i] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
  }
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  clickUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return clickUrl;
}

function playClick() {
  const sound = new Audio(clickSound());
  sound.volume = 0.85;
  void sound.play().catch(() => undefined);
}

/** iPhone has no vibrate API. Toggling a Safari switch during the tap plays the system click. */
function playHaptic() {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(12);
  } catch {
    /* Android haptics are optional. */
  }
  try {
    if (!switchInput) {
      switchInput = document.createElement('input');
      switchInput.type = 'checkbox';
      switchInput.setAttribute('switch', '');
      switchInput.setAttribute('aria-hidden', 'true');
      switchInput.tabIndex = -1;
      switchInput.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;bottom:0;left:0';
      document.body.appendChild(switchInput);
    }
    switchInput.click();
  } catch {
    /* A missing switch should not stop the tap. */
  }
}

export function playTap() {
  const now = performance.now();
  if (now - last < 40) return;
  last = now;
  playClick();
  playHaptic();
}

export function watchTaps() {
  const onPointer = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (!tapTarget(event.target)) return;
    playTap();
  };
  document.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.repeat) return;
    if (!tapTarget(event.target)) return;
    playTap();
  });
}
