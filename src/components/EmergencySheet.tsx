import { useState } from 'react';
import { SHUTOFF_LABEL, type EmergencyRecord, type ShutoffKind } from '../lib/emergency';
import { useHousehold } from '../lib/householdContext';
import { telHref } from '../lib/providers';
import { pushSharedHomeNow } from '../lib/sharedPhoto';
import { useOptionalStore } from '../lib/store';
import { uid } from '../lib/time';
import { PhotoImg } from './PhotoImg';
import { Modal, useToast } from './ui';

const KINDS = Object.keys(SHUTOFF_LABEL) as ShutoffKind[];

export function EmergencySheet({
  rows,
  onClose,
}: {
  rows: EmergencyRecord[];
  onClose: () => void;
}) {
  const store = useOptionalStore();
  const { demo } = useHousehold();
  const toast = useToast();
  const canEdit = Boolean(store) && store?.state.persona !== 'provider';
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<ShutoffKind>('water');
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [detail, setDetail] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmId, setConfirmId] = useState('');

  const persist = (next: EmergencyRecord[]) => {
    if (!store) return;
    if (!store.saveEmergency(next)) {
      toast('Could not save on this device.');
      return;
    }
    if (!demo) {
      void pushSharedHomeNow({ ...store.state, emergency: next }).catch(() => undefined);
    }
  };

  return (
    <Modal title="Emergency and shutoffs" onClose={onClose}>
      <div className="stack" data-testid="emergency-sheet">
        <div className="split">
          <h2 style={{ margin: 0 }}>Emergency & shutoffs</h2>
          {canEdit ? (
            <button type="button" className="btn btn-small btn-soft" onClick={() => setAdding((value) => !value)}>
              {adding ? 'Cancel' : 'Add contact or shutoff'}
            </button>
          ) : null}
        </div>
        <p className="muted" style={{ marginTop: 0 }}>This sheet stays on the phone if the signal drops.</p>
        {canEdit && adding ? (
          <form
            className="card stack"
            data-testid="emergency-add-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) {
                toast('Add a title first.');
                return;
              }
              const record: EmergencyRecord = {
                id: uid('em'),
                kind,
                title: title.trim(),
                location: location.trim(),
                detail: detail.trim(),
                phone: phone.trim() || undefined,
                updatedAt: new Date().toISOString(),
              };
              persist([...rows, record]);
              setTitle('');
              setLocation('');
              setDetail('');
              setPhone('');
              setAdding(false);
              toast('Emergency info saved.');
            }}
          >
            <label className="field">
              <span className="field-label">Type</span>
              <select value={kind} onChange={(event) => setKind(event.target.value as ShutoffKind)}>
                {KINDS.map((item) => (
                  <option key={item} value={item}>{SHUTOFF_LABEL[item]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Title</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Main water shutoff" />
            </label>
            <label className="field">
              <span className="field-label">Location</span>
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Hall closet, left of vacuum" />
            </label>
            <label className="field">
              <span className="field-label">Details</span>
              <textarea value={detail} onChange={(event) => setDetail(event.target.value)} placeholder="Blue valve. Turn clockwise." />
            </label>
            <label className="field">
              <span className="field-label">Phone (optional)</span>
              <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="212-555-0160" />
            </label>
            <button type="submit" className="btn">Save emergency info</button>
          </form>
        ) : null}
        {rows.length === 0 ? (
          <p className="empty">
            {canEdit ? 'No shutoffs or emergency contacts yet. Add your first one above.' : 'No emergency shutoffs or contacts have been added to this home yet.'}
          </p>
        ) : null}
        {rows.map((row) => (
          <article key={row.id} className="card stack" data-testid={`shutoff-${row.kind}`}>
            <div className="split">
              <strong>{row.title}</strong>
              <span className="chip">{SHUTOFF_LABEL[row.kind]}</span>
            </div>
            {row.location ? <p className="muted" style={{ margin: 0 }}>{row.location}</p> : null}
            {row.detail ? <p style={{ margin: 0 }}>{row.detail}</p> : null}
            {row.photo ? <PhotoImg src={row.photo} alt="" style={{ width: '100%', maxHeight: 120, objectFit: 'cover', borderRadius: 12 }} /> : null}
            <div className="cluster">
              {row.phone ? <a className="btn btn-small" href={telHref(row.phone)}>Call</a> : null}
              {canEdit ? (
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => setConfirmId(row.id)}
                >
                  Remove
                </button>
              ) : null}
            </div>
          </article>
        ))}
        <button type="button" className="btn" onClick={onClose}>Close</button>
        {confirmId ? (
          <div className="card stack" data-testid="emergency-remove-confirm">
            <strong>Remove this emergency entry?</strong>
            <p className="muted" style={{ margin: 0 }}>It leaves this home on every phone.</p>
            <div className="cluster">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  persist(rows.filter((entry) => entry.id !== confirmId));
                  setConfirmId('');
                  toast('Removed.');
                }}
              >
                Remove
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmId('')}>Keep it</button>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
