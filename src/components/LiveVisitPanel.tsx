import { useState } from 'react';
import { capturePhoto } from '../lib/native';
import { cacheMedia, mediaSrc, PHOTO_UPLOAD_FAILED } from '../lib/media';
import { fileToJpegBlob } from '../lib/images';
import { photoSaveFeedback, publishLocalSrc } from '../lib/photoUpload';
import { useToast } from './ui';
import { writeMediaFile } from '../lib/native/filesystem';
import { ensureVisitLists, leaveReady, liveVisitLabel } from '../lib/visitLive';
import { useStore } from '../lib/store';
import type { Visit } from '../lib/types';
import { uid } from '../lib/time';
import { RestockSheet } from './RestockSheet';

export function LiveVisitPanel({ visit }: { visit: Visit }) {
  const { state, checkInVisit, checkOutVisit, toggleVisitTask, addVisitProof } = useStore();
  const toast = useToast();
  const ready = ensureVisitLists(visit);
  const helper = state.persona === 'provider';
  const mine = helper && visit.spId === state.activeSpId;
  const [issueOpen, setIssueOpen] = useState(false);
  if (!mine && !visit.checkedInAt && visit.status !== 'scheduled') return null;

  const addProof = async (taskId?: string) => {
    const photo = await capturePhoto();
    if (!photo) return;
    const id = uid('proof');
    let jpeg: Blob;
    try {
      jpeg = await fileToJpegBlob(photo.blob);
    } catch {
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

  return (
    <section className="card stack" data-testid="live-visit">
      <div className="split">
        <h2 style={{ margin: 0 }}>Live visit</h2>
        <span className="chip" data-testid="live-visit-status">{liveVisitLabel(ready)}</span>
      </div>
      {mine && !ready.checkedInAt ? (
        <button type="button" className="btn" data-testid="check-in" onClick={() => checkInVisit(visit.id)}>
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
            disabled={!ready.checkedInAt}
            onClick={() => toggleVisitTask(visit.id, task.id)}
          >
            <span>{task.done ? '✓' : '○'}</span>
            <span>{task.label}</span>
          </button>
        ))}
      </div>
      {mine && ready.checkedInAt ? (
        <div className="cluster">
          <button type="button" className="btn btn-ghost" onClick={() => void addProof()}>Add photo</button>
          <button type="button" className="btn btn-soft" onClick={() => setIssueOpen(true)}>Running low</button>
          <button type="button" className="btn btn-ghost" onClick={() => setIssueOpen(true)}>Report issue</button>
        </div>
      ) : null}
      <div className="stack" data-testid="before-you-leave">
        <h3 style={{ margin: 0 }}>Before you leave</h3>
        {(ready.leaveChecklist ?? []).map((task) => (
          <button
            key={task.id}
            type="button"
            className={`task-row${task.done ? ' is-done' : ''}`}
            disabled={!ready.checkedInAt}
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
          onClick={() => checkOutVisit(visit.id)}
        >
          Check out
        </button>
      ) : null}
      {!ready.checkedInAt ? (
        <p className="muted" style={{ margin: 0 }}>
          {helper ? 'Check in when you arrive. The house sees that you are here.' : 'Waiting for check-in.'}
        </p>
      ) : null}
      {issueOpen ? <RestockSheet visitId={visit.id} onClose={() => setIssueOpen(false)} /> : null}
    </section>
  );
}
