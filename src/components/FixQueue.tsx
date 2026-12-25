import { useState } from 'react';
import { canRemoveHomeEntries, fixRemovalSummary } from '../lib/homeRemoval';
import { openFixIssues } from '../lib/restock';
import { useStore } from '../lib/store';
import { Modal, useToast } from './ui';

export function FixQueue() {
  const { state, setHouseIssueStatus, removeHouseIssue } = useStore();
  const toast = useToast();
  const [confirmId, setConfirmId] = useState('');
  if (state.persona !== 'customer') return null;
  const rows = openFixIssues(state.issues);
  const canRemove = canRemoveHomeEntries(state.persona);
  const confirming = rows.find((row) => row.id === confirmId);
  return (
    <section className="card stack" data-testid="fix-queue">
      <h2 style={{ margin: 0 }}>Fix Queue</h2>
      {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing waiting.</p> : null}
      {rows.map((issue) => (
        <article key={issue.id} className="stack queue-row">
          <div className="split">
            <strong>{issue.title}</strong>
            <span className="chip">Fix</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>{issue.room} · {issue.urgency}{issue.note ? ` · ${issue.note}` : ''}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setHouseIssueStatus(issue.id, 'resolved');
                toast(`Resolved "${issue.title}"`);
              }}
            >
              Resolved
            </button>
            {canRemove ? (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirmId(issue.id)}>
                Remove
              </button>
            ) : null}
          </div>
        </article>
      ))}
      {confirming ? (
        <Modal title="Remove queue item" onClose={() => setConfirmId('')}>
          <h2>Remove this item?</h2>
          <p className="muted">{fixRemovalSummary(confirming.title)}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (!removeHouseIssue(confirming.id)) {
                  toast('Could not save on this device.');
                  return;
                }
                setConfirmId('');
                toast(`Removed "${confirming.title}"`);
              }}
            >
              Remove item
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmId('')}>Keep it</button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}
