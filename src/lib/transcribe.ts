import { supabase } from './supabaseClient';
import { MAX_TRANSCRIBE_SEC } from './voiceFeedback';

export interface TranscribeProgress {
  label: string;
  percent: number | null;
}

/**
 * Transcription is a server job. The browser never downloads a speech model.
 * When the Edge Function is not deployed yet, the caller keeps the live caption
 * or the typed transcript.
 */
export async function transcribeBlob(
  blob: Blob,
  onProgress: (progress: TranscribeProgress) => void,
): Promise<{ text: string; truncated: boolean }> {
  onProgress({ label: 'Sending the recording…', percent: 10 });
  try {
    const body = new FormData();
    body.append('audio', blob, 'memo');
    const { data, error } = await supabase.functions.invoke('transcribe-voice', { body });
    if (error) throw error;
    const text = typeof data?.text === 'string' ? data.text.trim() : '';
    onProgress({ label: text ? 'Transcript ready' : 'No transcript yet', percent: 100 });
    return { text, truncated: blob.size > 0 && false };
  } catch {
    onProgress({ label: 'Type the transcript, or use Dictate.', percent: 100 });
    return { text: '', truncated: false };
  }
}

export { MAX_TRANSCRIBE_SEC };
