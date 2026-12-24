import { isNativePlatform } from './native/platform';
import { claimRestoreTicket } from './restoreHandoff';
import { ticketFromNativeUrl } from './restoreHold';

export async function watchNativeRestore(onRestored: (next: string | null) => void): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    const { App } = await import('@capacitor/app');
    const open = async (url: string) => {
      const parsed = ticketFromNativeUrl(url);
      if (!parsed) return;
      const claimed = await claimRestoreTicket(parsed.ticket);
      onRestored(claimed.next ?? parsed.next);
    };
    const launch = await App.getLaunchUrl();
    if (launch?.url) await open(launch.url);
    await App.addListener('appUrlOpen', (event) => {
      void open(event.url);
    });
  } catch {
    /* The web build has no native URL handler. */
  }
}
