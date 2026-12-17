import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui';
import { listAccountHomes, sessionEmail } from '../lib/account';
import { droppedCachedHome, readSeenAccountHomes, rememberAccountHomes } from '../lib/homeNotice';
import { LOST_ACCESS_COPY } from '../lib/syncFailure';
import { readMeta } from '../lib/householdCache';
import { useHousehold } from '../lib/householdContext';
import {
  approveJoinRequest,
  denyJoinRequest,
  listJoinRequests,
  myJoinRequests,
  ownRequestLine,
  quietJoinError,
  shouldListJoinRequests,
  type OwnJoinRequest,
  type OwnerJoinRequest,
} from '../lib/joinHome';

export function JoinRequestsPage() {
  const { demo, leaveHome } = useHousehold();
  const [pending, setPending] = useState<OwnerJoinRequest[]>([]);
  const [mine, setMine] = useState<OwnJoinRequest[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const homeId = readMeta()?.homeId ?? '';
  const owner = readMeta()?.role !== 'provider' && Boolean(homeId);

  const load = () => {
    setError('');
    const meta = readMeta();
    void sessionEmail().then(async (email) => {
      if (!email) {
        setMine([]);
        setPending([]);
        return;
      }
      void myJoinRequests()
        .then(setMine)
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load your requests.'));
      let ownedIds: string[] = [];
      try {
        const homes = await listAccountHomes();
        ownedIds = homes.map((home) => home.id);
      } catch {
        return;
      }
      const cachedHomeId = meta?.homeId ?? null;
      const dropped = droppedCachedHome({
        cachedHomeId,
        seenIds: readSeenAccountHomes(),
        currentIds: ownedIds,
      });
      rememberAccountHomes(ownedIds);
      if (cachedHomeId && !ownedIds.includes(cachedHomeId)) {
        if (dropped) leaveHome(LOST_ACCESS_COPY);
        setPending([]);
        return;
      }
      if (!shouldListJoinRequests({ signedIn: true, role: meta?.role, homeId: cachedHomeId, ownedHomeIds: ownedIds })) return;
      void listJoinRequests(cachedHomeId ?? '')
        .then(setPending)
        .catch((caught: unknown) => {
          const message = caught instanceof Error ? caught.message : 'Could not load requests for this home.';
          if (quietJoinError(message)) {
            setPending([]);
            return;
          }
          setError(message);
        });
    });
  };

  useEffect(() => {
    if (!demo) load();
  }, [demo, homeId, owner]);

  if (demo) {
    return <PageHeader title="The sample apartment does not take address requests" lede="Start a home to manage a real address." />;
  }

  const decide = (id: string, action: 'approve' | 'deny') => {
    setBusy(id);
    const run = action === 'approve' ? approveJoinRequest(id) : denyJoinRequest(id);
    void run
      .then(load)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not update that request.'))
      .finally(() => setBusy(''));
  };

  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Home"
        title="Address requests"
        lede="A request does not include a way to open the home. Approve adds that person as a customer."
        back={{ to: '/', label: 'Home' }}
      />
      {error ? <p className="notice">{error}</p> : null}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Waiting on you</h2>
        {!owner ? <p className="muted">Open the home you manage to approve requests.</p> : null}
        {owner && pending.length === 0 ? <p className="muted">No one is waiting.</p> : null}
        {pending.map((row) => (
          <div key={row.id} className="stack">
            <strong>{row.email}</strong>
            {row.note ? <p style={{ margin: 0 }}>{row.note}</p> : null}
            <div className="cluster">
              <button className="btn btn-small" type="button" disabled={busy === row.id} onClick={() => decide(row.id, 'approve')}>Approve</button>
              <button className="btn btn-small btn-ghost" type="button" disabled={busy === row.id} onClick={() => decide(row.id, 'deny')}>Deny</button>
            </div>
          </div>
        ))}
      </section>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Requests you sent</h2>
        {mine.length === 0 ? <p className="muted">None yet.</p> : null}
        {mine.map((row) => (
          <p key={row.id} style={{ margin: 0 }}>
            {ownRequestLine(row)}
          </p>
        ))}
      </section>
      {owner ? <Link className="tap-inline" to="/backup">Back up and transfer</Link> : <p className="muted">Only the homeowner can transfer this home.</p>}
    </div>
  );
}
