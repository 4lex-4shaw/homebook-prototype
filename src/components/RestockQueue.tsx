import { useState } from 'react';
import { canRemoveHomeEntries, restockRemovalSummary } from '../lib/homeRemoval';
import { openIssues } from '../lib/restock';
import { useStore } from '../lib/store';
import { Modal, useToast } from './ui';

export function RestockQueue() {
  const { state, setHouseIssueStatus, removeHouseIssue } = useStore();
  const toast = useToast();
  const [confirmId, setConfirmId] = useState('');
  if (state.persona !== 'customer') return null;
  const rows = openIssues(state.issues);
  const canRemove = canRemoveHomeEntries(state.persona);
  const confirming = rows.find((row) => row.id === confirmId);
  return (
    <section className="card stack" data-testid="restock-queue">
      <h2 style={{ margin: 0 }}>Restock & Fix Queue</h2>
      {rows.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing waiting.</p> : null}
      {rows.map((issue) => (
        <article key={issue.id} className="stack queue-row">
          <div className="split">
            <strong>{issue.title}</strong>
            <div className="cluster" style={{ gap: 6 }}>
              {issue.status === 'ordered' ? <span className="hb-pill">Ordered ✓</span> : null}
              <span className="chip">{issue.kind === 'restock' ? 'Restock' : 'Fix'}</span>
            </div>
          </div>
          <p className="muted" style={{ margin: 0 }}>{issue.room} · {issue.urgency}{issue.note ? ` · ${issue.note}` : ''}</p>
          <div className="cluster">
            {issue.kind === 'restock' ? (
              <>
                {issue.status === 'ordered' ? (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    disabled
                    aria-pressed="true"
                  >
                    Ordered ✓
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setHouseIssueStatus(issue.id, 'ordered');
                      toast(`Marked "${issue.title}" as ordered`);
                    }}
                  >
                    Ordered
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-small btn-soft"
                  onClick={() => {
                    setHouseIssueStatus(issue.id, 'restocked');
                    toast(`Marked "${issue.title}" as restocked`);
                  }}
                >
                  Restocked
                </button>
              </>
            ) : (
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
            )}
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
          <p className="muted">{restockRemovalSummary(confirming.title)}</p>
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
