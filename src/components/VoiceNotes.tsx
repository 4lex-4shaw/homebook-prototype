import { useEffect, useState } from 'react';
import { loadVoiceBlob } from '../lib/voiceMedia';
import { formatDayTime } from '../lib/time';
import { categoryMeta } from '../lib/types';
import type { VoiceFeedback } from '../lib/voiceFeedback';
import { Stars } from './ui';

export function VoicePlayer({ audioId, mediaPath }: { audioId: string; mediaPath?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let objectUrl = '';
    let cancelled = false;
    setMissing(false);
    setUrl(null);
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

  if (missing) return <p className="faint">This clip isn’t stored in this browser.</p>;
  if (!url) return <p className="faint">Loading clip…</p>;
  return <audio controls preload="none" src={url} aria-label="Play voice note" />;
}

export function VoiceNoteList({ notes }: { notes: VoiceFeedback[] }) {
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
        </article>
      ))}
    </div>
  );
}
