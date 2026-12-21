import { isNativePlatform, loadNative } from './platform';

export async function shareText(input: { title: string; text: string; url?: string }): Promise<'shared' | 'copied' | 'failed'> {
  const native = await loadNative(() => import('@capacitor/share'));
  if (native?.Share && isNativePlatform()) {
    try {
      await native.Share.share({ title: input.title, text: input.text, url: input.url, dialogTitle: input.title });
      return 'shared';
    } catch {
      /* Fall through to the browser. */
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: input.title, text: input.text, url: input.url });
      return 'shared';
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return 'failed';
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText([input.text, input.url].filter(Boolean).join('\n'));
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}
