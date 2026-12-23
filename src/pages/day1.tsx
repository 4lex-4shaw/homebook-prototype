import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ScreenHeader } from '../components/V3Header';
import { useStore } from '../lib/store';
import { buildTicketInsert } from '../lib/feedbackSync';
import { rememberFeedback } from '../lib/feedbackThanks';
import { submitToSupabase } from '../lib/feedbackRemote';
import { speechRecognitionCtor } from '../lib/speech';
import type { FeedbackType } from '../lib/tickets';
import { capturePhoto } from '../lib/native';
import { fileToJpegBlob } from '../lib/images';
import { cacheMedia, mediaSrc } from '../lib/media';
import { PhotoImg } from '../components/PhotoImg';
import { formatRange, uid } from '../lib/time';
import { saveClip } from '../lib/audioStore';
import { rememberVoiceBlob } from '../lib/voiceMedia';
import { publishChatMedia } from '../lib/photoUpload';

const NOTE_DRAFT_KEY = 'homebook.noteDraft';
const NOTE_MEDIA_KEY = 'homebook.noteMedia';

export function rememberNoteDraft(draft: { title: string; body: string }) {
  sessionStorage.setItem(NOTE_DRAFT_KEY, JSON.stringify(draft));
}

export function peekNoteDraft(): { title?: string; body?: string } | null {
  try {
    const raw = sessionStorage.getItem(NOTE_DRAFT_KEY);
    return raw ? JSON.parse(raw) as { title?: string; body?: string } : null;
  } catch {
    return null;
  }
}

export function peekNoteMedia(): { photoSrc?: string; videoName?: string } | null {
  try {
    const raw = sessionStorage.getItem(NOTE_MEDIA_KEY);
    return raw ? JSON.parse(raw) as { photoSrc?: string; videoName?: string } : null;
  } catch {
    return null;
  }
}

export function clearNoteDraft() {
  sessionStorage.removeItem(NOTE_DRAFT_KEY);
  sessionStorage.removeItem(NOTE_MEDIA_KEY);
}

export function takeNoteMedia(): { photoSrc?: string; videoName?: string } | null {
  const media = peekNoteMedia();
  sessionStorage.removeItem(NOTE_MEDIA_KEY);
  return media;
}

export function AnnotatePhotoPage() {
  const navigate = useNavigate();
  const [photo, setPhoto] = useState('');
  const [pins, setPins] = useState<Array<{ id: string; n: number; x: number; y: number; note: string }>>([]);
  const [error, setError] = useState('');
  const pick = () => {
    void capturePhoto().then(async (captured) => {
      if (!captured) return;
      const jpeg = await fileToJpegBlob(captured.blob);
      const imageId = `img-${Date.now()}`;
      await cacheMedia(imageId, jpeg, jpeg.type || 'image/jpeg');
      setPhoto(mediaSrc(imageId));
    }).catch(() => setError('Could not read that photo.'));
  };
  useEffect(() => {
    if (!photo) pick();
  }, [photo]);
  return (
    <div className="note-flow note-annotate" data-testid="note-annotate">
      <ScreenHeader
        title="Annotate Photo"
        sub="Tap image to drop a numbered pin"
        backTo="/knowledge/new"
        right={<button type="button" className="hb-pill note-save" onClick={() => {
          if (!photo) {
            setError('Add a photo first.');
            return;
          }
          sessionStorage.setItem(NOTE_MEDIA_KEY, JSON.stringify({ photoSrc: photo, pins }));
          navigate('/knowledge/new');
        }}>Attach</button>}
      />
      {error ? <p className="notice">{error}</p> : null}
      {!photo ? (
        <button type="button" className="btn" onClick={pick}>Choose a photo</button>
      ) : (
        <button
          type="button"
          className="annotate-photo"
          aria-label="Note photo"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const x = ((event.clientX - rect.left) / rect.width) * 100;
            const y = ((event.clientY - rect.top) / rect.height) * 100;
            setPins((current) => [...current, { id: `pin-${current.length + 1}`, n: current.length + 1, x, y, note: `Pin ${current.length + 1}` }]);
          }}
        >
          <PhotoImg src={photo} alt="Note attachment" />
          <span className="annotate-chip annotate-chip-right">{pins.length} Pins</span>
          {pins.map((pin) => (
            <span key={pin.id} className="annotate-pin" style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>{pin.n}</span>
          ))}
          <span className="annotate-hint">Tap anywhere on the photo to add a pin</span>
        </button>
      )}
      <div className="card annotate-callouts">
        {pins.map((pin) => (
          <label key={pin.id} className="annotate-callout">
            <span className="annotate-pin-dot">{pin.n}</span>
            <input value={pin.note} onChange={(event) => setPins((current) => current.map((row) => row.id === pin.id ? { ...row, note: event.target.value } : row))} />
          </label>
        ))}
      </div>
      <div className="v3-bottom-cta">
        <button type="button" className="btn btn-block" onClick={pick}>Choose a different photo</button>
      </div>
    </div>
  );
}

export function VideoWalkthroughPage() {
  const navigate = useNavigate();
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  return (
    <div className="note-flow" data-testid="note-video">
      <ScreenHeader title="Add Video Walkthrough" sub="Attach a video from this device" backTo="/knowledge/new" />
      <div className="card stack">
        <p className="muted">Choose a video file. Homebook attaches the file name to the note draft. Playback stays on this device until you save the note.</p>
        <label className="btn btn-ghost">
          Upload File
          <input
            type="file"
            accept="video/*"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setFileName(file.name);
            }}
          />
        </label>
        {fileName ? <p>Selected: {fileName}</p> : <p className="empty">No video selected.</p>}
        {error ? <p className="notice">{error}</p> : null}
      </div>
      <div className="v3-bottom-cta video-actions">
        <button type="button" className="btn" onClick={() => {
          if (!fileName) {
            setError('Choose a video first.');
            return;
          }
          sessionStorage.setItem(NOTE_MEDIA_KEY, JSON.stringify({ videoName: fileName }));
          navigate('/knowledge/new');
        }}>Attach Video</button>
      </div>
    </div>
  );
}

export function VoiceMessagePage() {
  const { state, sendMessage } = useStore();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const threadId = params.get('thread') || '';
  const thread = state.threads.find((row) => row.id === threadId)
    ?? (threadId.startsWith('thread-') ? { id: threadId, spId: threadId.slice('thread-'.length), clientId: 'self' } : undefined);
  const provider = state.providers.find((row) => row.id === thread?.spId);
  const [transcript, setTranscript] = useState('');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState('');
  const [clip, setClip] = useState<{ blob: Blob; mimeType: string } | null>(null);
  const attached = useRef(false);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunks.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks.current, { type: mimeType });
        if (blob.size && !attached.current) setClip({ blob, mimeType });
      };
      recorder.start();
      mediaRef.current = recorder;
      setRecording(true);
      const Ctor = speechRecognitionCtor();
      if (Ctor) {
        const recognition = new Ctor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        recognition.onresult = (event) => {
          const text = Array.from(event.results).map((row) => row[0]?.transcript ?? '').join(' ').trim();
          if (text) setTranscript(text);
        };
        recognition.start();
      }
    } catch {
      setError('Microphone access was blocked. Attach an audio file instead.');
    }
  };
  const stop = () => {
    const recorder = mediaRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
    setRecording(false);
  };
  useEffect(() => {
    void start();
    return () => stop();
    // Start recording when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!threadId || !thread) {
    return (
      <div className="v3-voice-page">
        <ScreenHeader title="Voice Message" sub="Open a thread first" backTo="/messages" />
        <p className="empty">Choose a conversation, then tap the microphone.</p>
      </div>
    );
  }
  return (
    <div className="v3-voice-page">
      <ScreenHeader title={`Voice Message · ${provider?.name ?? 'Thread'}`} sub={recording ? 'Recording' : 'Review the recording'} backTo={`/messages/${threadId}`} />
      <div className="card v3-voice-card">
        <div className="v3-voice-kicker">TRANSCRIPT (OPTIONAL)</div>
        <textarea
          className="v3-voice-transcript"
          value={transcript}
          onChange={(event) => setTranscript(event.target.value)}
          aria-label="Live transcript (editable)"
        />
        <label className="btn btn-ghost">
          Attach audio
          <input
            type="file"
            accept="audio/*"
            hidden
            data-testid="voice-attach"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              attached.current = true;
              stop();
              setClip({ blob: file, mimeType: file.type || 'audio/webm' });
            }}
          />
        </label>
        {clip ? <p className="muted">Audio ready ({Math.max(1, Math.round(clip.blob.size / 1024))} KB).</p> : <p className="muted">Stop recording or attach a clip before sending.</p>}
      </div>
      {error ? <p className="notice">{error}</p> : null}
      <div className="v3-voice-actions">
        <button type="button" className="btn btn-ghost" onClick={() => { stop(); navigate(`/messages/${threadId}`); }}>Cancel</button>
        <button type="button" className="btn" onClick={() => {
          void (async () => {
            stop();
            await new Promise((resolve) => window.setTimeout(resolve, 80));
            const recorded = clip ?? (chunks.current.length ? { blob: new Blob(chunks.current, { type: mediaRef.current?.mimeType || 'audio/webm' }), mimeType: mediaRef.current?.mimeType || 'audio/webm' } : null);
            if (!recorded?.blob.size) {
              setError('Record or attach audio before sending.');
              return;
            }
            const mediaId = uid('voice');
            try {
              await saveClip(mediaId, recorded.blob, recorded.mimeType);
              await cacheMedia(mediaId, recorded.blob, recorded.mimeType);
              await rememberVoiceBlob(mediaId, recorded.blob, recorded.mimeType);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : 'Could not save that recording.');
              return;
            }
            const body = transcript.trim() || 'Voice memo';
            const draft = {
              id: 'voice-draft',
              threadId,
              from: state.persona === 'provider' ? 'provider' as const : 'customer' as const,
              body,
              createdAt: new Date().toISOString(),
              kind: 'voice' as const,
              media: { mediaId, mimeType: recorded.mimeType, transcript: transcript.trim() || undefined },
            };
            const published = await publishChatMedia(draft).catch(() => draft);
            const sent = sendMessage(threadId, body, { kind: 'voice', media: published.media ?? draft.media });
            if (!sent) {
              setError('That voice message could not be saved. Try again.');
              return;
            }
            navigate(`/messages/${threadId}`);
          })();
        }}>Send voice message</button>
      </div>
    </div>
  );
}

export function ConfirmAppointmentPage() {
  const { id = '' } = useParams();
  const { state } = useStore();
  const visit = state.visits.find((row) => row.id === id) ?? state.visits.find((row) => row.status === 'awaiting');
  const provider = state.providers.find((row) => row.id === visit?.spId);
  if (!visit || !provider) {
    return (
      <div className="flow08-page">
        <ScreenHeader title="Confirm Appointment" sub="No visit is waiting" backTo="/schedule" />
        <p className="empty">There is no visit waiting for confirmation.</p>
      </div>
    );
  }
  return (
    <div className="flow08-page">
      <ScreenHeader title="Confirm Appointment" sub={formatRange(visit.start, visit.end)} backTo="/schedule" right={<span className="hb-pill hb-pill-warn">Confirm</span>} />
      <div className="hb-card-forest flow08-person">
        <div>
          <strong className="flow08-person-name">{provider.name} · {provider.service}</strong>
        </div>
      </div>
      <div className="v3-bottom-cta flow08-cta">
        {visit.confirmToken ? <Link className="btn" to={`/yes/${visit.confirmToken}`}>Confirm this visit</Link> : <Link className="btn" to={`/visits/${visit.id}`}>Open visit</Link>}
        <div className="flow08-split-actions">
          <Link className="btn btn-ghost" to={`/visits/${visit.id}`}>Open visit</Link>
        </div>
      </div>
    </div>
  );
}

export function RequestReschedulePage() {
  const { state } = useStore();
  const visit = state.visits.find((row) => row.status === 'scheduled' || row.status === 'awaiting');
  return (
    <div className="flow08-page">
      <ScreenHeader title="Request Reschedule" sub="Ask in the visit thread" backTo="/schedule" />
      {visit ? (
        <Link className="btn" to={`/visits/${visit.id}`}>Open the visit to request a new time</Link>
      ) : (
        <p className="empty">No upcoming visit to reschedule.</p>
      )}
    </div>
  );
}

export function CancelAppointmentPage() {
  const { state, cancelVisit } = useStore();
  const navigate = useNavigate();
  const visit = state.visits.find((row) => row.status === 'scheduled' || row.status === 'awaiting');
  if (!visit) {
    return (
      <div className="flow08-page">
        <ScreenHeader title="Cancel Appointment?" sub="No visit to cancel" backTo="/schedule" />
        <p className="empty">There is no upcoming visit to cancel.</p>
      </div>
    );
  }
  return (
    <div className="flow08-page">
      <ScreenHeader title="Cancel Appointment?" sub={formatRange(visit.start, visit.end)} backTo="/schedule" />
      <div className="v3-bottom-cta flow08-cta">
        <button type="button" className="btn btn-danger" onClick={() => {
          cancelVisit(visit.id);
          navigate(state.persona === 'provider' ? '/sp' : '/schedule');
        }}>Confirm Cancellation</button>
        <Link className="btn btn-ghost" to="/schedule">Keep Appointment</Link>
      </div>
    </div>
  );
}

export function FeedbackPage() {
  const [type, setType] = useState<FeedbackType>('idea');
  const [text, setText] = useState('');
  const [attach, setAttach] = useState(true);
  const [notice, setNotice] = useState('');
  const [dictating, setDictating] = useState(false);
  const chips: Array<[FeedbackType, string]> = [['idea', '💡 Idea'], ['bug', '🐛 Bug'], ['confusing', '😕 Confusing'], ['other', '★ Praise']];
  const dictate = () => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setNotice('Speech recognition is not available in this browser.');
      return;
    }
    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript?.trim();
      if (spoken) setText((current) => `${current} ${spoken}`.trim());
    };
    recognition.onend = () => setDictating(false);
    setDictating(true);
    recognition.start();
  };
  const submit = async () => {
    const built = buildTicketInsert({
      text,
      type,
      testerName: '',
      context: {
        route: attach ? location.hash : location.hash,
        flow: 'feedback',
        step: 'compose',
        screen: 'FeedbackPage',
        routeFlow: 'feedback',
        routeStep: 'compose',
        routeScreen: 'FeedbackPage',
        overlay: '',
        role: 'customer',
        activeSpId: '',
        entityIds: {},
        viewport: `${window.innerWidth}×${window.innerHeight}`,
        device: navigator.userAgent,
        appVersion: __APP_VERSION__,
        commit: __APP_COMMIT__,
      },
    });
    if (!built.ok) {
      setNotice(built.reason);
      return;
    }
    const result = await submitToSupabase(built.row);
    rememberFeedback(built.row.id);
    setNotice(result.status === 'sent' ? 'Sent to the review queue.' : 'Queued, will send');
  };
  return (
    <div className="v3-flow feedback-compose" data-testid="feedback-page">
      <ScreenHeader title="Feedback to Homebook" sub="Help us improve the app" backTo="/settings" />
      <div className="feedback-chips">
        {chips.filter(([id]) => id !== 'other').map(([id, label]) => (
          <button key={id} type="button" className={`feedback-chip${type === id ? ' on' : ''}`} onClick={() => setType(id)}>{label}</button>
        ))}
      </div>
      <div className="feedback-chips">
        <button type="button" className={`feedback-chip${type === 'other' ? ' on' : ''}`} onClick={() => setType('other')}>★ Praise</button>
      </div>
      <div className="card feedback-box">
        <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label="Feedback" placeholder="What should we know?" />
        <div className="split feedback-box-foot">
          <button type="button" className="hb-pill" onClick={dictate}>{dictating ? 'Listening…' : '🎙 Dictate Feedback'}</button>
          <span className="faint">{text.length} chars</span>
        </div>
      </div>
      <div className="card split">
        <div>
          <strong>Attach current screen context</strong>
          <div className="muted">Screen: {location.hash || '#/'}</div>
        </div>
        <button type="button" role="switch" aria-checked={attach} aria-label="Attach current screen context" className={`hb-toggle${attach ? '' : ' off'}`} onClick={() => setAttach(!attach)} />
      </div>
      {notice ? <p className="notice" role="status">{notice}</p> : null}
      <div className="v3-flow-cta">
        <button type="button" className="btn btn-block" onClick={() => void submit()}>Send Feedback to Team →</button>
      </div>
    </div>
  );
}
