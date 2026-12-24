import { openIssues } from '../lib/restock';
import { useStore } from '../lib/store';
import { useToast } from './ui';

export function RestockQueue() {
  const { state, setHouseIssueStatus } = useStore();
  const toast = useToast();
  if (state.persona !== 'customer') return null;
  const rows = openIssues(state.issues);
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
          </div>
        </article>
      ))}
    </section>
  );
}
