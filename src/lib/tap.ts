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

let audio: AudioContext | null = null;
let last = 0;

function tone() {
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  if (!audio) audio = new Ctx();
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  const now = audio.currentTime;
  const body = audio.createOscillator();
  const air = audio.createOscillator();
  const mix = audio.createGain();
  const airGain = audio.createGain();
  body.type = 'sine';
  air.type = 'triangle';
  body.frequency.setValueAtTime(720, now);
  body.frequency.exponentialRampToValueAtTime(480, now + 0.04);
  air.frequency.setValueAtTime(1440, now);
  airGain.gain.setValueAtTime(0.22, now);
  mix.gain.setValueAtTime(0.0001, now);
  mix.gain.exponentialRampToValueAtTime(0.03, now + 0.005);
  mix.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
  body.connect(mix);
  air.connect(airGain);
  airGain.connect(mix);
  mix.connect(audio.destination);
  body.start(now);
  air.start(now);
  body.stop(now + 0.055);
  air.stop(now + 0.03);
}

export function playTap() {
  const now = performance.now();
  if (now - last < 40) return;
  last = now;
  try {
    tone();
  } catch {
    /* A blocked audio device should not stop the click. */
  }
  try {
    navigator.vibrate?.(8);
  } catch {
    /* Haptics are optional. */
  }
}

export function watchTaps() {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) return;
      if (!tapTarget(event.target)) return;
      playTap();
    },
    { passive: true },
  );
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.repeat) return;
    if (!tapTarget(event.target)) return;
    playTap();
  });
}
