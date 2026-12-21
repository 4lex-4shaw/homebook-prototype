import { isNativePlatform, loadNative } from './platform';

export interface CapturedPhoto {
  blob: Blob;
  mimeType: string;
  source: 'native' | 'web';
}

async function blobFromWebUrl(url: string, mimeType: string): Promise<Blob> {
  const response = await fetch(url);
  const blob = await response.blob();
  return blob.size ? blob : new Blob([], { type: mimeType });
}

export async function capturePhoto(): Promise<CapturedPhoto | null> {
  const native = await loadNative(() => import('@capacitor/camera'));
  if (native?.Camera && isNativePlatform()) {
    const photo = await native.Camera.getPhoto({
      quality: 82,
      resultType: native.CameraResultType.Uri,
      source: native.CameraSource.Prompt,
    });
    if (!photo.webPath) return null;
    const mimeType = photo.format === 'png' ? 'image/png' : 'image/jpeg';
    return { blob: await blobFromWebUrl(photo.webPath, mimeType), mimeType, source: 'native' };
  }
  return pickWebPhoto();
}

export function pickWebPhoto(): Promise<CapturedPhoto | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      resolve({ blob: file, mimeType: file.type || 'image/jpeg', source: 'web' });
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

export async function cameraAvailable(): Promise<boolean> {
  if (isNativePlatform()) {
    const native = await loadNative(() => import('@capacitor/camera'));
    return Boolean(native?.Camera);
  }
  return true;
}
