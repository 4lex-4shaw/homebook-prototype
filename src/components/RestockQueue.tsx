import { openIssues } from '../lib/restock';
import { useStore } from '../lib/store';

export function RestockQueue() {
  const { state, setHouseIssueStatus } = useStore();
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
            <span className="chip">{issue.kind === 'restock' ? 'Restock' : 'Fix'}</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>{issue.room} · {issue.urgency}{issue.note ? ` · ${issue.note}` : ''}</p>
          <div className="cluster">
            {issue.kind === 'restock' ? (
              <>
                <button type="button" className="btn btn-small" onClick={() => setHouseIssueStatus(issue.id, 'ordered')}>Ordered</button>
                <button type="button" className="btn btn-small btn-soft" onClick={() => setHouseIssueStatus(issue.id, 'restocked')}>Restocked</button>
              </>
            ) : (
              <button type="button" className="btn btn-small" onClick={() => setHouseIssueStatus(issue.id, 'resolved')}>Resolved</button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
