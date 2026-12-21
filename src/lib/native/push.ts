import { isNativePlatform, loadNative } from './platform';

export type PushStatus = 'native' | 'web' | 'denied' | 'unavailable';

export async function registerPush(): Promise<PushStatus> {
  const native = await loadNative(() => import('@capacitor/push-notifications'));
  if (native?.PushNotifications && isNativePlatform()) {
    const permission = await native.PushNotifications.requestPermissions();
    if (permission.receive !== 'granted') return 'denied';
    await native.PushNotifications.register();
    return 'native';
  }
  if (typeof Notification === 'undefined') return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission === 'granted') return 'web';
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' ? 'web' : result === 'denied' ? 'denied' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export async function pushReady(): Promise<PushStatus> {
  if (isNativePlatform()) {
    const native = await loadNative(() => import('@capacitor/push-notifications'));
    return native?.PushNotifications ? 'native' : 'unavailable';
  }
  return typeof Notification === 'undefined' ? 'unavailable' : 'web';
}
