import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { money } from '../lib/time';
import { capturePhoto } from '../lib/native';
import { cacheMedia, mediaSrc, PHOTO_UPLOAD_FAILED } from '../lib/media';
import { fileToJpegBlob } from '../lib/images';
import { photoSaveFeedback, publishLocalSrc } from '../lib/photoUpload';
import { useToast } from './ui';
import { writeMediaFile } from '../lib/native/filesystem';
import { ensureVisitLists, leaveReady, liveVisitLabel, visitSectionLabel } from '../lib/visitLive';
import { providerHourlyRate } from '../lib/acceptedVisits';
import { useStore } from '../lib/store';
import { useHousehold } from '../lib/householdContext';
import type { IssueKind, Visit } from '../lib/types';
import { uid } from '../lib/time';
import { PhotoImg } from './PhotoImg';
import { RestockSheet } from './RestockSheet';

export function LiveVisitPanel({ visit }: { visit: Visit }) {
  const { state, checkInVisit, checkOutVisit, toggleVisitTask, addVisitProof } = useStore();
  const { demo } = useHousehold();
  const toast = useToast();
  const ready = ensureVisitLists(visit);
  const helper = state.persona === 'provider';
  const mine = helper && visit.spId === state.activeSpId;
  const [issueKind, setIssueKind] = useState<IssueKind | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const navigate = useNavigate();
  useEffect(() => {
    if (!ready.checkedInAt || ready.checkedOutAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ready.checkedInAt, ready.checkedOutAt]);
  useEffect(() => {
    if (!mine || !ready.checkedInAt || ready.checkedOutAt) return;
    window.scrollTo(0, 0);
  }, [mine, ready.checkedInAt, ready.checkedOutAt]);
  if (!mine && !visit.checkedInAt && visit.status !== 'scheduled') return null;
  const oneTime = (state.oneTimeNotes ?? []).find((note) => note.visitId === visit.id && !note.readAt);
  const provider = state.providers.find((row) => row.id === visit.spId);
  const elapsedMs = ready.checkedInAt ? Math.max(0, now - +new Date(ready.checkedInAt)) : 0;
  const elapsed = [Math.floor(elapsedMs / 3600000), Math.floor(elapsedMs / 60000) % 60, Math.floor(elapsedMs / 1000) % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
  const scheduledHours = Math.max(0.25, (+new Date(visit.end) - +new Date(visit.start)) / 3600000);
  const estimate = (providerHourlyRate(provider, state.visits) || visit.amount || 0) * scheduledHours;
  const doneCount = (ready.checklist ?? []).filter((task) => task.done).length;

  const addProof = async (taskId?: string) => {
    const photo = await capturePhoto();
    if (!photo) return;
    const id = uid('proof');
    let jpeg: Blob;
    try {
      jpeg = await fileToJpegBlob(photo.blob);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'That photo could not be read.');
      return;
    }
    await writeMediaFile(id, jpeg, jpeg.type || 'image/jpeg');
    await cacheMedia(id, jpeg, jpeg.type || 'image/jpeg');
    let photoSrc = mediaSrc(id);
    try {
      photoSrc = await publishLocalSrc(photoSrc, 'visits');
    } catch (error) {
      toast(error instanceof Error ? error.message : PHOTO_UPLOAD_FAILED);
      return;
    }
    addVisitProof(visit.id, {
      id,
      taskId,
      mediaId: id,
      photoSrc,
      caption: taskId ? 'Task photo' : 'Visit photo',
      createdAt: new Date().toISOString(),
    });
    toast(photoSaveFeedback(photoSrc));
  };

  if (mine && ready.checkedInAt && !ready.checkedOutAt) {
    const clockedInAt = ready.checkedInAt;
    return (
      <section className="flow08-live" data-testid="live-visit">
        <div className="hb-card-forest flow08-timer">
          <div>
            <div className="flow08-timer-label">CLOCKED IN {demo ? '9:02 AM' : new Date(clockedInAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div>
            <div className="hb-mono flow08-timer-value">{demo ? '02:45:12' : elapsed}</div>
          </div>
          <div className="flow08-timer-est">
            <div className="flow08-timer-label">SESSION EST.</div>
            <div className="hb-mono flow08-timer-money">{money(demo ? 123.75 : estimate)}</div>
          </div>
        </div>
        <span className="chip" data-testid="live-visit-status" hidden>{liveVisitLabel(ready)}</span>
        {oneTime || demo ? (
          <div className="card flow08-onetime">
            <div className="flow08-onetime-kicker">⏱ 1-TIME NOTE FOR TODAY</div>
            <div>{demo ? 'Sign for wine delivery (~10:30 AM) & leave in entryway.' : oneTime?.body}</div>
          </div>
        ) : null}
        <div className="card flow08-checklist" data-testid="visit-checklist">
          <strong>Checklist ({demo ? '3/4' : `${doneCount}/${(ready.checklist ?? []).length}`})</strong>
          {(ready.checklist ?? []).map((task) => (
            <button key={task.id} type="button" className={`flow08-check${task.done || demo ? ' is-done' : ''}`} onClick={() => toggleVisitTask(visit.id, task.id)}>
              <span>{task.done || demo ? '✓' : '○'}</span>
              <span>{task.label}</span>
            </button>
          ))}
        </div>
        <div className="flow08-split-actions">
          <Link className="btn btn-soft" to="/receipt-scan">🧾 Add Receipt</Link>
          <button type="button" className="btn btn-ghost" data-testid="add-proof-photo" onClick={() => void addProof()}>Add photo</button>
        </div>
        <div className="cluster">
          <button type="button" className="btn btn-soft" onClick={() => setIssueKind('restock')}>Running low</button>
          <button type="button" className="btn btn-ghost" onClick={() => setIssueKind('issue')}>Report issue</button>
        </div>
        <div className="stack" data-testid="before-you-leave">
          <strong>Before you leave</strong>
          {(ready.leaveChecklist ?? []).map((task) => (
            <button key={task.id} type="button" className={`flow08-check${task.done ? ' is-done' : ''}`} onClick={() => toggleVisitTask(visit.id, task.id, true)}>
              <span>{task.done ? '✓' : '○'}</span>
              <span>{task.label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn"
          data-testid="check-out"
          disabled={!demo && !leaveReady(ready)}
          onClick={() => {
            checkOutVisit(visit.id);
            navigate('/clock-out');
          }}
        >
          ⏹ Clock Out & Log to Invoice →
        </button>
        {issueKind ? <RestockSheet visitId={visit.id} initialKind={issueKind} onClose={() => setIssueKind(null)} /> : null}
      </section>
    );
  }

  return (
    <section className="card stack" data-testid="live-visit">
      <div className="split">
        <h2 style={{ margin: 0 }}>{visitSectionLabel(ready)}</h2>
        <span className="chip" data-testid="live-visit-status">{liveVisitLabel(ready)}</span>
      </div>
      {mine && !ready.checkedInAt ? (
        <button type="button" className="btn" data-testid="check-in" onClick={() => {
          checkInVisit(visit.id);
        }}>
          Check in
        </button>
      ) : null}
      <div className="stack" data-testid="visit-checklist">
        <h3 style={{ margin: 0 }}>Checklist</h3>
        {(ready.checklist ?? []).map((task) => (
          <button
            key={task.id}
            type="button"
            className={`task-row${task.done ? ' is-done' : ''}`}
            disabled={!mine || !ready.checkedInAt || Boolean(ready.checkedOutAt)}
            onClick={() => toggleVisitTask(visit.id, task.id)}
          >
            <span>{task.done ? '✓' : '○'}</span>
            <span>{task.label}</span>
          </button>
        ))}
      </div>
      {mine && ready.checkedInAt && !ready.checkedOutAt ? (
        <div className="cluster">
          <button type="button" className="btn btn-ghost" data-testid="add-proof-photo" onClick={() => void addProof()}>Add photo</button>
          <button type="button" className="btn btn-soft" onClick={() => setIssueKind('restock')}>Running low</button>
          <button type="button" className="btn btn-ghost" onClick={() => setIssueKind('issue')}>Report issue</button>
        </div>
      ) : null}
      {(ready.proof ?? []).some((entry) => entry.photoSrc) ? (
        <div className="stack" data-testid="visit-proof-photos">
          <h3 style={{ margin: 0 }}>Visit photos</h3>
          <div className="photo-grid">
            {(ready.proof ?? []).filter((entry) => Boolean(entry.photoSrc)).map((entry) => (
              <figure key={entry.id} className="photo card" style={{ margin: 0 }}>
                <PhotoImg src={entry.photoSrc!} alt={entry.caption || 'Visit photo'} />
                {entry.caption ? <figcaption className="muted">{entry.caption}</figcaption> : null}
              </figure>
            ))}
          </div>
        </div>
      ) : null}
      <div className="stack" data-testid="before-you-leave">
        <h3 style={{ margin: 0 }}>Before you leave</h3>
        {(ready.leaveChecklist ?? []).map((task) => (
          <button
            key={task.id}
            type="button"
            className={`task-row${task.done ? ' is-done' : ''}`}
            disabled={!mine || !ready.checkedInAt || Boolean(ready.checkedOutAt)}
            onClick={() => toggleVisitTask(visit.id, task.id, true)}
          >
            <span>{task.done ? '✓' : '○'}</span>
            <span>{task.label}</span>
          </button>
        ))}
      </div>
      {mine && ready.checkedInAt && !ready.checkedOutAt ? (
        <button
          type="button"
          className="btn"
          data-testid="check-out"
          disabled={!leaveReady(ready)}
          onClick={() => {
            checkOutVisit(visit.id);
            navigate('/clock-out');
          }}
        >
          Check out
        </button>
      ) : null}
      {!ready.checkedInAt ? (
        <p className="muted" style={{ margin: 0 }}>
          {helper ? 'Check in when you arrive. The house sees that you are here.' : 'Waiting for check-in.'}
        </p>
      ) : null}
      {issueKind ? <RestockSheet visitId={visit.id} initialKind={issueKind} onClose={() => setIssueKind(null)} /> : null}
    </section>
  );
}
