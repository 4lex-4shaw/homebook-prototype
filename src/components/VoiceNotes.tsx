import { useEffect, useRef, useState } from 'react';
import { loadVoiceBlob } from '../lib/voiceMedia';
import { formatDayTime } from '../lib/time';
import { categoryMeta } from '../lib/types';
import type { VoiceFeedback } from '../lib/voiceFeedback';
import { Stars } from './ui';

export function formatVoiceClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = seconds < 1 ? 1 : Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** Chrome reports Infinity for many MediaRecorder webm blobs until the clip is seeked. */
export async function resolveAudioDuration(audio: HTMLAudioElement): Promise<number> {
  if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      audio.removeEventListener('durationchange', finish);
      audio.removeEventListener('timeupdate', finish);
      resolve();
    };
    audio.addEventListener('durationchange', finish);
    audio.addEventListener('timeupdate', finish);
    try {
      audio.currentTime = 1e101;
    } catch {
      finish();
    }
    window.setTimeout(finish, 900);
  });
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
  try {
    audio.currentTime = 0;
  } catch {
    /* Some browsers reject a seek before metadata is ready. */
  }
  return duration;
}

export function VoicePlayer({ audioId, mediaPath }: { audioId: string; mediaPath?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    setMissing(false);
    setUrl(null);
    setCurrent(0);
    setDuration(0);
    const source = mediaPath
      ? (mediaPath.startsWith('storage:') ? mediaPath : `storage:${mediaPath}`)
      : audioId;
    const load = (attempt: number) => {
      loadVoiceBlob(source)
        .then((blob) => {
          if (cancelled) return;
          if (!blob) {
            if (attempt < 4) {
              window.setTimeout(() => load(attempt + 1), 800);
              return;
            }
            setMissing(true);
            return;
          }
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => {
          if (cancelled) return;
          if (attempt < 4) {
            window.setTimeout(() => load(attempt + 1), 800);
            return;
          }
          setMissing(true);
        });
    };
    load(0);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [audioId, mediaPath]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !url) return;
    let stop = false;
    const sync = () => {
      if (stop) return;
      setCurrent(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
    };
    const onMeta = () => {
      void resolveAudioDuration(audio).then((value) => {
        if (!stop && value > 0) setDuration(value);
        sync();
      });
    };
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('timeupdate', sync);
    const onPlay = () => {
      setPlaying(true);
      sync();
    };
    const onPause = () => {
      setPlaying(false);
      sync();
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onPause);
    if (audio.readyState >= 1) onMeta();
    return () => {
      stop = true;
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('timeupdate', sync);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onPause);
    };
  }, [url]);

  if (missing) return <p className="faint">This clip isn’t stored in this browser.</p>;
  if (!url) return <p className="faint">Loading clip…</p>;
  return (
    <div className="voice-player">
      <audio ref={audioRef} preload="metadata" src={url} aria-label="Play voice note" />
      <button
        type="button"
        className="voice-player-toggle"
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        onClick={() => {
          const audio = audioRef.current;
          if (!audio) return;
          if (audio.paused) void audio.play();
          else audio.pause();
        }}
      >
        {playing ? 'Pause' : 'Play'}
      </button>
      <p className="voice-player-time" data-testid="voice-player-time">
        {formatVoiceClock(current)} / {formatVoiceClock(duration)}
      </p>
    </div>
  );
}

export function VoiceNoteList({ notes, onRemove }: { notes: VoiceFeedback[]; onRemove?: (id: string) => void }) {
  const ordered = [...notes].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  if (!ordered.length) {
    return <p className="muted">No voice notes yet.</p>;
  }
  return (
    <div className="stack">
      {ordered.map((note) => (
        <article key={note.id} className="card stack voice-note">
          <div className="split">
            <span className="chip">Voice</span>
            <time dateTime={note.createdAt}>{formatDayTime(note.createdAt)}</time>
          </div>
          <p style={{ margin: 0 }}>{note.transcript}</p>
          <div className="cluster">
            {note.rating ? <Stars value={note.rating} /> : null}
            {note.category ? <span className="chip">{categoryMeta(note.category).label}</span> : null}
            <span className="faint">{note.source === 'upload' ? 'Uploaded memo' : 'Recorded in the app'}</span>
          </div>
          {note.audioId ? <VoicePlayer audioId={note.audioId} /> : <p className="faint">No audio was stored. The written note is saved.</p>}
          {onRemove ? (
            <button type="button" className="btn btn-small btn-ghost" onClick={() => onRemove(note.id)}>
              Remove voice note
            </button>
          ) : null}
        </article>
      ))}
    </div>
  );
}
