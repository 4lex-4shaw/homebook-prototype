import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/ui';
import { listAccountHomes, nextHomeAfterLoss, sessionSignedIn } from '../lib/account';
import { droppedCachedHome, readSeenAccountHomes, rememberAccountHomes } from '../lib/homeNotice';
import { LOST_ACCESS_COPY } from '../lib/syncFailure';
import { forgetSideMeta, readMeta } from '../lib/householdCache';
import { homeIdFilter, watchHomeTables } from '../lib/homeRealtime';
import { useHousehold } from '../lib/householdContext';
import {
  approveJoinRequest,
  denyJoinRequest,
  listHomeMembers,
  listJoinRequests,
  myJoinRequests,
  ownRequestLine,
  quietJoinError,
  removeHomeMember,
  shouldListJoinRequests,
  type HomeMember,
  type OwnJoinRequest,
  type OwnerJoinRequest,
} from '../lib/joinHome';

export function JoinRequestsPage() {
  const { demo, leaveHome, openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const [pending, setPending] = useState<OwnerJoinRequest[]>([]);
  const [members, setMembers] = useState<HomeMember[]>([]);
  const [mine, setMine] = useState<OwnJoinRequest[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmMember, setConfirmMember] = useState('');
  const meta = readMeta();
  const homeId = meta?.homeId ?? '';
  const owner = meta?.role !== 'provider' && (meta?.isOwner !== false || meta?.role === 'co_owner' || meta?.coOwner === true) && Boolean(homeId);

  const load = () => {
    setError('');
    const meta = readMeta();
    void sessionSignedIn().then(async (signedIn) => {
      if (!signedIn) {
        setMine([]);
        setPending([]);
        setMembers([]);
        return;
      }
      void myJoinRequests()
        .then(setMine)
        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load your requests.'));
      let homes: Awaited<ReturnType<typeof listAccountHomes>> = [];
      try {
        homes = await listAccountHomes({ fresh: true });
      } catch {
        return;
      }
      const ownedIds = homes.map((home) => home.id);
      const cachedHomeId = meta?.homeId ?? null;
      const dropped = droppedCachedHome({
        cachedHomeId,
        seenIds: readSeenAccountHomes(),
        currentIds: ownedIds,
      });
      rememberAccountHomes(ownedIds);
      if (cachedHomeId && !ownedIds.includes(cachedHomeId)) {
        if (dropped) {
          const remaining = nextHomeAfterLoss(homes, cachedHomeId);
          if (remaining) {
            try {
              await openAccountHome(remaining);
              forgetSideMeta(cachedHomeId);
              navigate(remaining.role === 'provider' ? '/sp' : '/');
            } catch {
              /* Keep the current screen if the remaining home cannot be opened yet. */
            }
          } else {
            leaveHome(LOST_ACCESS_COPY);
          }
        }
        setPending([]);
        return;
      }
      if (!shouldListJoinRequests({ signedIn: true, role: meta?.role, homeId: cachedHomeId, isOwner: meta?.isOwner, ownedHomeIds: ownedIds })) return;
      void listHomeMembers(cachedHomeId ?? '')
        .then(setMembers)
        .catch(() => setMembers([]));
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

  useEffect(() => {
    if (demo || !homeId || !owner) return;
    const handle = watchHomeTables(`join-requests-${homeId}`, [
      { table: 'home_join_requests', filter: homeIdFilter(homeId) },
    ], () => load());
    return () => handle.unsubscribe();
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
        lede="Approve lets them open this home. They cannot see the recovery code, delete the home, or transfer it. You can remove them later."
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
      {owner ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>People in this home</h2>
          {members.length === 0 ? <p className="muted">Only you, so far.</p> : null}
          {members.map((member) => (
            <div key={member.user_id} className="stack">
              <strong>{member.email}</strong>
              <p className="muted" style={{ margin: 0 }}>{member.is_owner ? 'Owner' : 'Can use this home'}</p>
              {!member.is_owner && confirmMember === member.user_id ? (
                <div className="cluster">
                  <p className="notice" style={{ margin: 0 }}>Remove {member.email}? They lose access to this home.</p>
                  <button
                    className="btn btn-small btn-danger"
                    type="button"
                    disabled={busy === member.user_id}
                    onClick={() => {
                      setBusy(member.user_id);
                      void removeHomeMember(homeId, member.user_id)
                        .then(load)
                        .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not remove that person.'))
                        .finally(() => {
                          setBusy('');
                          setConfirmMember('');
                        });
                    }}
                  >
                    Remove access
                  </button>
                  <button className="btn btn-small btn-ghost" type="button" onClick={() => setConfirmMember('')}>Keep</button>
                </div>
              ) : null}
              {!member.is_owner && confirmMember !== member.user_id ? (
                <button className="btn btn-small btn-ghost" type="button" onClick={() => setConfirmMember(member.user_id)}>Remove</button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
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
