export function isNativePlatform(): boolean {
  try {
    const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    return Boolean(cap?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export async function loadNative<T>(loader: () => Promise<T>): Promise<T | null> {
  if (!isNativePlatform()) return null;
  try {
    return await loader();
  } catch {
    return null;
  }
}
