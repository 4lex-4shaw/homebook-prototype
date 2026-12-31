import { cacheMedia, loadCachedMedia } from '../media';
import { isSigningOut } from '../signOutFlag';
import { isNativePlatform, loadNative } from './platform';

export async function writeMediaFile(id: string, blob: Blob, mimeType: string): Promise<'native' | 'web'> {
  if (isSigningOut()) return 'web';
  await cacheMedia(id, blob, mimeType);
  if (isSigningOut()) return 'web';
  const native = await loadNative(() => import('@capacitor/filesystem'));
  if (native?.Filesystem && isNativePlatform()) {
    if (isSigningOut()) return 'web';
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    await native.Filesystem.writeFile({
      path: `homebook/${id}`,
      data: btoa(binary),
      directory: native.Directory.Data,
      recursive: true,
    });
    return 'native';
  }
  return 'web';
}

export async function readMediaFile(id: string): Promise<Blob | null> {
  const cached = await loadCachedMedia(id);
  if (cached) return cached;
  const native = await loadNative(() => import('@capacitor/filesystem'));
  if (native?.Filesystem && isNativePlatform()) {
    try {
      const file = await native.Filesystem.readFile({
        path: `homebook/${id}`,
        directory: native.Directory.Data,
      });
      if (typeof file.data !== 'string') return null;
      const binary = atob(file.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes]);
    } catch {
      return null;
    }
  }
  return null;
}

export async function filesystemReady(): Promise<'native' | 'web'> {
  if (!isNativePlatform()) return 'web';
  const native = await loadNative(() => import('@capacitor/filesystem'));
  return native?.Filesystem ? 'native' : 'web';
}
