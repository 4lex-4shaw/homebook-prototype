export const MAX_CLIP_SECONDS = 15;
export const CLIP_TOO_LONG = 'Clips can be 15 seconds.';

export function clipDurationProblem(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Could not read that clip.';
  if (seconds > MAX_CLIP_SECONDS + 0.05) return CLIP_TOO_LONG;
  return null;
}

export function readVideoDuration(file: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that clip.'));
    };
    video.src = url;
  });
}

export async function clipFileProblem(file: File): Promise<string | null> {
  const type = file.type.toLowerCase();
  if (!type.startsWith('video/')) return 'That file is not a video.';
  try {
    return clipDurationProblem(await readVideoDuration(file));
  } catch {
    return 'Could not read that clip.';
  }
}
