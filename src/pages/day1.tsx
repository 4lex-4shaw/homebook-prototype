import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ScreenHeader } from '../components/V3Header';
import { useStore } from '../lib/store';
import { buildTicketInsert } from '../lib/feedbackSync';
import { rememberFeedback } from '../lib/feedbackThanks';
import { submitToSupabase } from '../lib/feedbackRemote';
import { speechRecognitionCtor } from '../lib/speech';
import type { FeedbackType } from '../lib/tickets';

export function AnnotatePhotoPage() {
  const navigate = useNavigate();
  const [pins, setPins] = useState([
    { id: 'pin-1', n: 1, x: 32, y: 39, note: 'Turn dial to Delicates / Cold' },
    { id: 'pin-2', n: 2, x: 70, y: 61, note: 'Use 1 cap unscented detergent only' },
  ]);
  return (
    <div className="note-flow note-annotate" data-testid="note-annotate">
      <ScreenHeader
        title="Annotate Photo"
        sub="Tap image to drop a numbered pin"
        backTo="/knowledge/new"
        right={<button type="button" className="hb-pill note-save" onClick={() => navigate('/knowledge/new')}>Attach</button>}
      />
      <button
        type="button"
        className="annotate-photo"
        aria-label="Washer control dial photo"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - rect.left) / rect.width) * 100;
          const y = ((event.clientY - rect.top) / rect.height) * 100;
          setPins((current) => [...current, { id: `pin-${current.length + 1}`, n: current.length + 1, x, y, note: `Pin ${current.length + 1}` }]);
        }}
      >
        <img src="images/washer-dial.svg" alt="Washer control dial" />
        <span className="annotate-chip annotate-chip-left">Washer Control Dial</span>
        <span className="annotate-chip annotate-chip-right">{pins.length} Pins</span>
        {pins.map((pin) => (
          <span key={pin.id} className="annotate-pin" style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>{pin.n}</span>
        ))}
        <span className="annotate-hint">Tap anywhere on the photo to add a pin</span>
      </button>
      <div className="card annotate-callouts">
        {pins.map((pin) => (
          <div key={pin.id} className="annotate-callout">
            <span className="annotate-pin-dot">{pin.n}</span>
            <span>
              {pin.n === 1 ? <>Turn dial to <strong>Delicates / Cold</strong></> : pin.n === 2 ? <>Use <strong>1 cap</strong> unscented detergent only</> : pin.note}
            </span>
          </div>
        ))}
      </div>
      <div className="v3-bottom-cta">
        <button type="button" className="btn btn-block">+ Add Another Photo</button>
      </div>
    </div>
  );
}

export function VideoWalkthroughPage() {
  const navigate = useNavigate();
  const [captions, setCaptions] = useState(true);
  return (
    <div className="note-flow" data-testid="note-video">
      <ScreenHeader title="Add Video Walkthrough" sub="Up to 2 min · Auto-captioned for SPs" backTo="/knowledge/new" />
      <div className="video-stage">
        <div className="video-stage-top">
          <span className="hb-pill hb-pill-red">● 0:24 / 2:00</span>
          <span className="hb-pill video-hd">HD · Audio On</span>
        </div>
        <div className="video-play" aria-hidden>▶</div>
        <p className="video-caption"><strong>CC:</strong> “Press and hold the silver lever for 3 seconds until the green light stops blinking.”</p>
      </div>
      <div className="card split">
        <div>
          <strong>Auto-translate captions</strong>
          <div className="muted">Translates to Maria’s Spanish automatically</div>
        </div>
        <button type="button" role="switch" aria-checked={captions} aria-label="Auto-translate captions" className={`hb-toggle${captions ? '' : ' off'}`} onClick={() => setCaptions(!captions)} />
      </div>
      <div className="v3-bottom-cta video-actions">
        <button type="button" className="btn btn-ghost">Upload File</button>
        <button type="button" className="btn" onClick={() => navigate('/knowledge/new')}>Attach Video ✓</button>
      </div>
    </div>
  );
}

export function VoiceMessagePage() {
  const { state, sendMessage } = useStore();
  const navigate = useNavigate();
  const [transcript, setTranscript] = useState('“Hi Maria, we’re running low on unscented dishwasher pods — feel free to grab a pack at Trader Joe’s and add the receipt to your draft invoice!”');
  return (
    <div className="v3-voice-page">
      <ScreenHeader title="Voice Message · Maria" sub="Auto-transcribing & translating to ES" backTo="/messages/thread-maria" right={<span className="hb-pill hb-pill-red">● 0:09</span>} />
      <div className="card v3-voice-card">
        <div className="v3-voice-kicker">LIVE TRANSCRIPT (EDITABLE)</div>
        <textarea
          className="v3-voice-transcript"
          value={transcript}
          onChange={(event) => setTranscript(event.target.value)}
          aria-label="Live transcript (editable)"
        />
        <div className="v3-voice-preview">🌐 Spanish preview sent: “Hola Maria, nos quedan pocas pastillas…”</div>
      </div>
      <div className="hb-card-forest v3-voice-wave">
        <div className="dictate-wave" aria-hidden>
          {[10, 20, 14, 26, 18, 24, 12, 22, 16].map((height) => <span key={height} style={{ height }} />)}
        </div>
        <strong>0:09</strong>
      </div>
      <div className="v3-voice-actions">
        <button type="button" className="btn btn-ghost" onClick={() => navigate('/messages/thread-maria')}>Cancel</button>
        <button type="button" className="btn" onClick={() => {
          sendMessage('thread-maria', transcript.replace(/^[“"]|[”"]$/g, ''));
          navigate('/messages/thread-maria');
        }}>Send Transcript + Audio ↑</button>
      </div>
      <span hidden>{state.persona}</span>
    </div>
  );
}

export function ConfirmAppointmentPage() {
  const { id = 'visit-maria-alex-confirm' } = useParams();
  const { state } = useStore();
  const navigate = useNavigate();
  const visit = state.visits.find((row) => row.id === id) ?? state.visits.find((row) => row.status === 'awaiting');
  const provider = state.providers.find((row) => row.id === visit?.spId) ?? state.providers.find((row) => row.id === 'sp-maria');
  const [note, setNote] = useState('');
  return (
    <div className="flow08-page">
      <ScreenHeader title="Confirm Appointment" sub="Thu Dec 24 · 9:00 AM – 12:00 PM" backTo="/schedule" right={<span className="hb-pill hb-pill-warn">Confirm</span>} />
      <div className="hb-card-forest flow08-person">
        <span className="flow08-avatar" aria-hidden>👩🏽</span>
        <div>
          <strong className="flow08-person-name">{provider?.name ?? 'Maria Alvarez'} · Cleaning</strong>
          <div className="flow08-person-sub">Chelsea Apt 4B · Est. 3 hrs ($135)</div>
        </div>
      </div>
      <div className="card flow08-notes">
        <div className="flow08-kicker">APPOINTMENT NOTES (EITHER PERSONA)</div>
        <div className="flow08-note flow08-note-plain">
          <strong>Sarah (Co-owner):</strong> “Guest bedroom sheets are already stripped — fresh set is on the chair!”
        </div>
        <div className="flow08-note flow08-note-sage">
          <strong>Maria (Provider):</strong> “Got it! Bringing the steam mop for the kitchen tile.”
        </div>
        <label className="flow08-note-input">
          <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add a confirmation note…" aria-label="Add a confirmation note" />
          <span aria-hidden>🎙</span>
        </label>
      </div>
      <div className="v3-bottom-cta flow08-cta">
        <button type="button" className="btn" onClick={() => navigate('/schedule')}>✓ Confirm Appointment</button>
        <div className="flow08-split-actions">
          <Link className="btn btn-ghost" to="/reschedule">Reschedule</Link>
          <Link className="btn flow08-btn-danger-soft" to="/cancel-visit">Cancel</Link>
        </div>
      </div>
    </div>
  );
}

export function RequestReschedulePage() {
  const [slot, setSlot] = useState<'fri' | 'mon'>('fri');
  return (
    <div className="flow08-page">
      <ScreenHeader title="Request Reschedule" sub="Smart mode based on provider setup" backTo="/schedule" />
      <div className="hb-card-sage flow08-sage-strong">
        <div className="split">
          <strong className="flow08-forest-title">📅 Live Calendar Available</strong>
          <span className="hb-pill flow08-pill-on">Maria · Synced</span>
        </div>
        <p className="flow08-copy">Maria keeps her Homebook calendar updated — pick an open slot directly:</p>
        <div className="flow08-slot-grid">
          <button type="button" className={`card flow08-pick${slot === 'fri' ? ' is-open' : ''}`} onClick={() => setSlot('fri')}>
            <strong>Fri Dec 25</strong>
            <div className="flow08-ok">9:00 AM–12:00</div>
          </button>
          <button type="button" className={`card flow08-pick${slot === 'mon' ? ' is-open' : ''}`} onClick={() => setSlot('mon')}>
            <strong>Mon Dec 28</strong>
            <div className="flow08-muted">1:00 PM–4:00</div>
          </button>
        </div>
        <button type="button" className="btn">{slot === 'fri' ? 'Request Fri 9:00 AM Slot' : 'Request Mon 1:00 PM Slot'}</button>
      </div>
      <div className="card flow08-chat-card">
        <div className="split">
          <strong>💬 Reschedule via Chat</strong>
          <span className="hb-pill hb-pill-muted">All Providers</span>
        </div>
        <p className="flow08-muted">For providers who don’t use the calendar (e.g. Jordan), reschedule goes directly to your shared chat thread.</p>
        <Link className="btn btn-ghost" to="/messages/thread-maria">Message Provider to Reschedule →</Link>
      </div>
    </div>
  );
}

export function CancelAppointmentPage() {
  const { state, cancelVisit } = useStore();
  const navigate = useNavigate();
  const visit = state.visits.find((row) => row.id === 'visit-maria-alex-next') ?? state.visits.find((row) => row.status === 'scheduled');
  const [reason, setReason] = useState('We caught a cold and want to keep you safe — sorry for the late notice!');
  return (
    <div className="flow08-page">
      <ScreenHeader title="Cancel Appointment?" sub="Thu Dec 24 · 9:00 AM · Maria Alvarez" backTo="/schedule" />
      <div className="card flow08-late">
        <strong>⚠ Late Cancellation (&lt; 24 hours notice)</strong>
        <p>Because this visit starts in 14 hours, Maria may choose to send a cancellation fee invoice per her policy.</p>
      </div>
      <label className="field">
        <span className="field-label">Reason / Note to Maria (Optional)</span>
        <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} />
      </label>
      <div className="card flow08-help">
        <strong>Note:</strong> Service Providers can also cancel an appointment from their end (e.g. illness/emergency) with 1-tap reschedule prompt.
      </div>
      <div className="v3-bottom-cta flow08-cta">
        <button type="button" className="btn btn-danger" onClick={() => {
          if (visit) cancelVisit(visit.id);
          navigate(state.persona === 'provider' ? '/cancel-fee' : '/schedule');
        }}>Confirm Cancellation</button>
        <Link className="btn btn-ghost" to="/schedule">Keep Appointment</Link>
      </div>
    </div>
  );
}

export function FeedbackPage() {
  const [type, setType] = useState<FeedbackType>('idea');
  const [text, setText] = useState('Multi-session draft invoices are a lifesaver! Would love a 1-tap button to add a recurring Venmo reminder on Day 2.');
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
        route: attach ? '/invoice-draft' : location.hash,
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
        <textarea value={text} onChange={(event) => setText(event.target.value)} aria-label="Feedback" />
        <div className="split feedback-box-foot">
          <button type="button" className="hb-pill" onClick={dictate}>{dictating ? 'Listening…' : '🎙 Dictate Feedback'}</button>
          <span className="faint">{text.length} chars</span>
        </div>
      </div>
      <div className="card split">
        <div>
          <strong>Attach current screen context</strong>
          <div className="muted">Screen: Invoicing › Draft #HB-2048</div>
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
