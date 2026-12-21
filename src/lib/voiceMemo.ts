import { canRecordAudio, speechRecognitionCtor } from './speech';

export interface VoiceCapture {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  waveform: number[];
  transcript: string;
}

export function demoWaveform(seed = 7, bars = 24): number[] {
  const values: number[] = [];
  let n = seed;
  for (let i = 0; i < bars; i += 1) {
    n = (n * 17 + 11) % 97;
    values.push(0.22 + (n % 70) / 100);
  }
  return values;
}

export function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  return '';
}

export function voiceMemoReady(): boolean {
  return canRecordAudio();
}

export async function demoVoiceCapture(transcript: string): Promise<VoiceCapture> {
  const bytes = new Uint8Array(64).map((_, index) => (index * 13) % 255);
  const blob = new Blob([bytes], { type: 'audio/webm' });
  return {
    blob,
    mimeType: 'audio/webm',
    durationSec: 4,
    waveform: demoWaveform(),
    transcript,
  };
}

export function startLiveTranscript(onText: (text: string) => void): { stop: () => void } {
  const Ctor = speechRecognitionCtor();
  if (!Ctor) return { stop: () => undefined };
  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = 'en-US';
  recognition.onresult = (event) => {
    const last = event.results[event.results.length - 1];
    const text = last?.[0]?.transcript?.trim() ?? '';
    if (text) onText(text);
  };
  try {
    recognition.start();
  } catch {
    return { stop: () => undefined };
  }
  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        /* already stopped */
      }
    },
  };
}

export async function recordVoiceMemo(input: {
  holdMs?: number;
  onWaveform?: (bars: number[]) => void;
  onTranscript?: (text: string) => void;
}): Promise<VoiceCapture> {
  if (!voiceMemoReady()) return demoVoiceCapture(input.onTranscript ? '' : 'Voice memo');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const mimeType = pickRecorderMime();
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];
  const waveform: number[] = [];
  let transcript = '';
  const live = startLiveTranscript((text) => {
    transcript = text;
    input.onTranscript?.(text);
  });
  const audio = new AudioContext();
  const source = audio.createMediaStreamSource(stream);
  const analyser = audio.createAnalyser();
  analyser.fftSize = 64;
  source.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const started = performance.now();
  const tick = () => {
    analyser.getByteFrequencyData(data);
    const avg = data.reduce((sum, value) => sum + value, 0) / (data.length * 255);
    waveform.push(Math.max(0.12, avg));
    input.onWaveform?.(waveform.slice(-24));
  };
  const timer = window.setInterval(tick, 80);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();
  await new Promise((resolve) => window.setTimeout(resolve, input.holdMs ?? 1200));
  if (recorder.state !== 'inactive') recorder.stop();
  await stopped;
  window.clearInterval(timer);
  live.stop();
  stream.getTracks().forEach((track) => track.stop());
  await audio.close().catch(() => undefined);
  const blob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
  return {
    blob: blob.size ? blob : (await demoVoiceCapture(transcript)).blob,
    mimeType: blob.type || 'audio/webm',
    durationSec: Math.max(1, Math.round((performance.now() - started) / 1000)),
    waveform: waveform.length ? waveform.slice(-24) : demoWaveform(),
    transcript,
  };
}
