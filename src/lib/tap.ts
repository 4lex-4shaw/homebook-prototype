import { FEEDBACK_KEY, feedbackKind, readMuted, shouldPlayFeedback, vibrationPattern, type FeedbackKind } from './feedback';

const TAP_SELECTOR = 'button, a, [role="button"], summary, .chip-button, .slot, .cal-day';

/** Text entry. Checkboxes, radios, and submit inputs are controls, not typing. */
export function isTextEntry(node: EventTarget | null): boolean {
  if (!(node instanceof Element)) return false;
  if (node.closest('[contenteditable="true"]')) return true;
  const field = node.closest('textarea, select, input');
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) return true;
  if (field instanceof HTMLInputElement) {
    const type = field.type;
    if (
      type === 'button' ||
      type === 'submit' ||
      type === 'reset' ||
      type === 'checkbox' ||
      type === 'radio' ||
      type === 'file' ||
      type === 'range' ||
      type === 'color' ||
      type === 'hidden'
    ) {
      return false;
    }
    return true;
  }
  return false;
}

/** Space and Enter activate a control once. They are not taps while someone is typing. */
export function keystrokeIsTap(input: { key: string; repeat: boolean; targetIsText: boolean; focusIsText: boolean }): boolean {
  if (input.repeat || input.targetIsText || input.focusIsText) return false;
  return input.key === 'Enter' || input.key === ' ';
}

export function labelWrapsFocus(target: EventTarget | null, focus: EventTarget | null): boolean {
  if (!(target instanceof Element) || !(focus instanceof Element)) return false;
  const label = target.closest('label');
  return Boolean(label && label.contains(focus));
}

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

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function tone(kind: FeedbackKind) {
  const Ctx = window.AudioContext;
  if (!Ctx) return;
  if (!audio) audio = new Ctx();
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
  const now = audio.currentTime;
  const body = audio.createOscillator();
  const mix = audio.createGain();
  const start = kind === 'warning' || kind === 'error' ? 220 : kind === 'success' ? 660 : 520;
  const end = kind === 'error' ? 180 : kind === 'success' ? 880 : 420;
  body.type = 'sine';
  body.frequency.setValueAtTime(start, now);
  body.frequency.exponentialRampToValueAtTime(end, now + 0.06);
  mix.gain.setValueAtTime(0.0001, now);
  mix.gain.exponentialRampToValueAtTime(0.025, now + 0.008);
  mix.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'error' ? 0.12 : 0.07));
  body.connect(mix);
  mix.connect(audio.destination);
  body.start(now);
  body.stop(now + 0.13);
}

async function nativeHaptic(kind: FeedbackKind): Promise<boolean> {
  try {
    const [{ Capacitor }, { Haptics, ImpactStyle, NotificationType }] = await Promise.all([
      import('@capacitor/core'),
      import('@capacitor/haptics'),
    ]);
    if (!Capacitor.isNativePlatform()) return false;
    if (kind === 'error') await Haptics.notification({ type: NotificationType.Error });
    else if (kind === 'warning') await Haptics.notification({ type: NotificationType.Warning });
    else if (kind === 'success') await Haptics.impact({ style: ImpactStyle.Medium });
    else if (kind === 'record') await Haptics.impact({ style: ImpactStyle.Heavy });
    else await Haptics.impact({ style: ImpactStyle.Light });
    return true;
  } catch {
    return false;
  }
}

export function playFeedback(kind: FeedbackKind) {
  if (!shouldPlayFeedback({ muted: readMuted(window.localStorage), reducedMotion: reducedMotion() })) return;
  const now = performance.now();
  if (now - last < 40) return;
  last = now;
  try {
    tone(kind);
  } catch {
    /* A blocked audio device should not stop the click. */
  }
  void nativeHaptic(kind).then((played) => {
    if (played) return;
    try {
      navigator.vibrate?.(vibrationPattern(kind));
    } catch {
      /* iOS Safari and desktop browsers have no vibration API. */
    }
  });
}

export function playTap() {
  playFeedback('selection');
}

/** Set before the click finishes bubbling, so a refused submit plays the error pattern. */
export function markSubmit(event: { nativeEvent: Event }, kind: 'success' | 'error') {
  const submitter = (event.nativeEvent as SubmitEvent).submitter;
  if (submitter instanceof Element) submitter.setAttribute('data-feedback', kind);
}

export function setFeedbackMuted(muted: boolean) {
  window.localStorage.setItem(FEEDBACK_KEY, muted ? 'off' : 'on');
}

export function feedbackMuted(): boolean {
  return readMuted(window.localStorage);
}

export function watchTaps() {
  const fire = (target: EventTarget | null) => {
    const control = tapTarget(target);
    if (!control) return;
    playFeedback(feedbackKind(control.className, control.getAttribute('data-feedback')));
  };
  document.addEventListener('click', (event) => {
    const focus = document.activeElement;
    if (isTextEntry(focus) && (isTextEntry(event.target) || labelWrapsFocus(event.target, focus))) return;
    fire(event.target);
  });
  document.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (!keystrokeIsTap({
      key: event.key,
      repeat: event.repeat,
      targetIsText: isTextEntry(event.target),
      focusIsText: isTextEntry(document.activeElement),
    })) return;
    fire(event.target);
  });
}
