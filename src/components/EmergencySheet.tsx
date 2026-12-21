import { SHUTOFF_LABEL, type EmergencyRecord } from '../lib/emergency';
import { asset } from '../lib/links';
import { telHref } from '../lib/providers';
import { Modal } from './ui';

export function EmergencySheet({
  rows,
  onClose,
}: {
  rows: EmergencyRecord[];
  onClose: () => void;
}) {
  return (
    <Modal title="Emergency and shutoffs" onClose={onClose}>
      <div className="stack" data-testid="emergency-sheet">
        <h2>Emergency & shutoffs</h2>
        <p className="muted" style={{ marginTop: 0 }}>This sheet stays on the phone if the signal drops.</p>
        {rows.map((row) => (
          <article key={row.id} className="card stack" data-testid={`shutoff-${row.kind}`}>
            <div className="split">
              <strong>{row.title}</strong>
              <span className="chip">{SHUTOFF_LABEL[row.kind]}</span>
            </div>
            <p className="muted" style={{ margin: 0 }}>{row.location}</p>
            <p style={{ margin: 0 }}>{row.detail}</p>
            {row.photo ? <img src={asset(row.photo)} alt="" style={{ width: '100%', maxHeight: 120, objectFit: 'cover', borderRadius: 12 }} /> : null}
            {row.phone ? <a className="btn btn-small" href={telHref(row.phone)}>Call</a> : null}
          </article>
        ))}
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
