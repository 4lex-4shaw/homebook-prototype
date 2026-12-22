import { useState } from 'react';
import { capturePhoto } from '../lib/native';
import { cacheMedia, mediaSrc, PHOTO_UPLOAD_FAILED } from '../lib/media';
import { fileToJpegBlob } from '../lib/images';
import { photoSaveFeedback, publishLocalSrc } from '../lib/photoUpload';
import { useToast } from './ui';
import { PhotoImg } from './PhotoImg';
import { writeMediaFile } from '../lib/native/filesystem';
import { reimbursementProblem, statusLabel, visibleReimbursements } from '../lib/pay';
import { useStore } from '../lib/store';
import { uid } from '../lib/time';
import { money } from '../lib/time';
import { PayHandoff } from './PayHandoff';
import { providerById } from '../data/load';

export function ReimbursePanel() {
  const { state, submitReimbursement, reviewReimbursement } = useStore();
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const rows = visibleReimbursements(state);
  const helper = state.persona === 'provider';
  if (!helper && rows.length === 0) return null;

  return (
    <section className="card stack" data-testid="reimburse-panel">
      <h2 style={{ margin: 0 }}>Expense receipts</h2>
      {helper ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const parsedAmount = Number(amount);
            const cleanNote = note.trim();
            const problem = reimbursementProblem(parsedAmount, cleanNote);
            if (problem) {
              toast(problem);
              return;
            }
            const created = submitReimbursement({ amount: parsedAmount, note: cleanNote });
            if (!created) {
              toast('Could not submit that receipt.');
              return;
            }
            toast('Receipt sent.');
            setAmount('');
            setNote('');
          }}
        >
          <label className="field">
            <span className="field-label">Amount</span>
            <input inputMode="decimal" value={amount} placeholder="12.40" onChange={(event) => setAmount(event.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Note</span>
            <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="What was this for?" />
          </label>
          <div className="cluster">
            <button className="btn" type="submit">Send receipt</button>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => {
                const parsedAmount = Number(amount);
                const cleanNote = note.trim();
                const problem = reimbursementProblem(parsedAmount, cleanNote);
                if (problem) {
                  toast(problem);
                  return;
                }
                void (async () => {
                  const photo = await capturePhoto().catch(() => null);
                  if (!photo) return;
                  const mediaId = uid('rcpt');
                  let jpeg: Blob;
                  try {
                    jpeg = await fileToJpegBlob(photo.blob);
                  } catch (error) {
                    toast(error instanceof Error ? error.message : 'That photo could not be read.');
                    return;
                  }
                  await writeMediaFile(mediaId, jpeg, jpeg.type || 'image/jpeg');
                  await cacheMedia(mediaId, jpeg, jpeg.type || 'image/jpeg');
                  let receiptSrc = mediaSrc(mediaId);
                  try {
                    receiptSrc = await publishLocalSrc(receiptSrc, 'receipts');
                  } catch (error) {
                    toast(error instanceof Error ? error.message : PHOTO_UPLOAD_FAILED);
                    return;
                  }
                  submitReimbursement({ amount: parsedAmount, note: cleanNote, receiptSrc, mediaId });
                  toast(photoSaveFeedback(receiptSrc));
                  setAmount('');
                  setNote('');
                })();
              }}
            >
              Add photo
            </button>
          </div>
        </form>
      ) : null}
      {rows.map((row) => {
        const provider = providerById(row.spId);
        return (
          <article key={row.id} className="stack queue-row">
            <div className="split">
              <strong>{money(row.amount)}</strong>
              <span className="chip">{statusLabel(row.status)}</span>
            </div>
            <p className="muted" style={{ margin: 0 }}>{provider?.name.split(' ')[0]} · {row.note}</p>
            {row.receiptSrc ? <PhotoImg src={row.receiptSrc} alt="Receipt" style={{ width: '100%', maxHeight: 160, objectFit: 'cover', borderRadius: 12 }} /> : null}
            {!helper && row.status === 'submitted' ? (
              <div className="cluster">
                <button type="button" className="btn btn-small" onClick={() => reviewReimbursement(row.id, 'approved')}>Approve</button>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => reviewReimbursement(row.id, 'declined')}>Decline</button>
              </div>
            ) : null}
            {!helper && row.status === 'approved' ? (
              <>
                <PayHandoff
                  handles={{ venmo: provider?.venmo ?? '', zelle: provider?.zelle ?? '', appleCash: provider?.appleCash || provider?.phone || '' }}
                  amount={row.amount}
                  memo={`Homebook receipt · ${row.note}`}
                  spId={row.spId}
                  reimbursementId={row.id}
                />
                <button type="button" className="btn btn-soft" onClick={() => reviewReimbursement(row.id, 'paid')}>Mark paid</button>
              </>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}
