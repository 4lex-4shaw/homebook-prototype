/** MIME types the homebook-media bucket accepts after the wav migration. */
export const HOME_AUDIO_MIME_TYPES = [
  'audio/mp4',
  'audio/webm',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
] as const;

export const HOME_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export function normalizeAudioType(mimeType: string | undefined, fallback = 'audio/webm'): string {
  const raw = (mimeType || '').split(';')[0]?.trim().toLowerCase() || '';
  if (raw === 'audio/mp3' || raw === 'audio/x-mpeg') return 'audio/mpeg';
  if (raw === 'audio/x-wav' || raw === 'audio/wave' || raw === 'audio/vnd.wave') return 'audio/wav';
  if (raw === 'audio/m4a' || raw === 'audio/x-m4a') return 'audio/mp4';
  if (raw.startsWith('audio/')) return raw;
  return fallback;
}

export function audioTypeAllowed(mimeType: string): boolean {
  return (HOME_AUDIO_MIME_TYPES as readonly string[]).includes(normalizeAudioType(mimeType));
}

function recorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  return '';
}

/** Re-encode WAV to webm or mp4 so a bucket that rejects wav can still store the clip. */
export async function encodeAudioForStorage(blob: Blob, mimeType: string): Promise<{ blob: Blob; contentType: string }> {
  const normalized = normalizeAudioType(mimeType || blob.type);
  if (normalized !== 'audio/wav' || typeof AudioContext === 'undefined' || typeof MediaRecorder === 'undefined') {
    return { blob, contentType: normalized };
  }
  const target = recorderMime();
  if (!target) return { blob, contentType: 'audio/wav' };
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const dest = context.createMediaStreamDestination();
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.connect(dest);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(dest.stream, { mimeType: target });
    const done = new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error('Could not convert that WAV clip.'));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || target }));
    });
    recorder.start();
    source.start();
    await new Promise((resolve) => window.setTimeout(resolve, Math.ceil(decoded.duration * 1000) + 80));
    if (recorder.state !== 'inactive') recorder.stop();
    const encoded = await done;
    if (!encoded.size) return { blob, contentType: 'audio/wav' };
    return { blob: encoded, contentType: normalizeAudioType(encoded.type, target.split(';')[0] || 'audio/webm') };
  } catch {
    return { blob, contentType: 'audio/wav' };
  } finally {
    await context.close().catch(() => undefined);
  }
}

export function normalizeVideoType(mimeType: string | undefined): string {
  const raw = (mimeType || '').split(';')[0]?.trim().toLowerCase() || '';
  if ((HOME_VIDEO_MIME_TYPES as readonly string[]).includes(raw)) return raw;
  return 'video/mp4';
}
