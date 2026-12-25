import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listAccountHomes, sessionSignedIn, type AccountHome } from '../lib/account';
import { forgetSideMeta, readMeta } from '../lib/householdCache';
import { useHousehold } from '../lib/householdContext';
import { rememberAccountHomes } from '../lib/homeNotice';
import { accountHomeSide, accountHomeLabel, currentMembershipRole } from '../lib/roleView';
import {
  homeRemovalConfirmLabel,
  homeRemovalCopy,
  homeRemovalKind,
  homeRemovalTitle,
  nextHomeAfterRemoval,
  remainingAccountHomes,
  removeHomeFromAccount,
  roleSideForOpenHome,
} from '../lib/removeHome';
import { Modal } from './ui';

export function ProfileHomes() {
  const { demo, openAccountHome, leaveHome } = useHousehold();
  const navigate = useNavigate();
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<AccountHome | null>(null);
  const [busy, setBusy] = useState(false);
  const openMeta = demo ? null : readMeta();
  const openId = openMeta?.homeId ?? null;
  const openRole = currentMembershipRole(openMeta);

  const load = async () => {
    const signedInNow = await sessionSignedIn();
    if (!signedInNow) {
      setSignedIn(false);
      setHomes([]);
      return;
    }
    setSignedIn(true);
    const rows = await listAccountHomes({ fresh: true });
    rememberAccountHomes(rows.map((home) => home.id));
    setHomes(rows);
  };

  useEffect(() => {
    if (demo) return;
    let stop = false;
    void load().catch((caught: unknown) => {
      if (!stop) setError(caught instanceof Error ? caught.message : 'Homes could not be loaded.');
    });
    return () => {
      stop = true;
    };
  }, [demo]);

  if (demo) return null;

  const confirmRemove = async () => {
    if (!pending || busy) return;
    setBusy(true);
    setError('');
    const removing = pending;
    const wasOpen = openId === removing.id && openRole === removing.role;
    try {
      await removeHomeFromAccount(removing);
      const remaining = await remainingAccountHomes();
      setHomes(remaining);
      setPending(null);
      if (!wasOpen) return;
      const next = nextHomeAfterRemoval(remaining, roleSideForOpenHome());
      if (next) {
        await openAccountHome(next);
        forgetSideMeta(removing.id, [accountHomeSide(removing)]);
        navigate(next.role === 'provider' ? '/sp' : '/', { replace: true });
        return;
      }
      leaveHome(`${removing.name} was removed from your profile.`);
      navigate('/', { replace: true });
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : 'That home could not be removed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" data-testid="profile-homes">
      <p className="section-kicker">HOMES ON THIS ACCOUNT</p>
      {!signedIn ? <p className="muted">Sign in to see every home on this account.</p> : null}
      {signedIn && homes.length === 0 ? <p className="muted">No homes on this account.</p> : null}
      {homes.map((home) => (
        <div key={`${home.id}-${home.role}`} className="card split profile-row profile-home-row" data-testid="profile-home-row">
          <div className="person">
            <span className="home-thumb" aria-hidden>🏠</span>
            <div>
              <strong>{home.name}</strong>
              <div className="muted home-meta">{[home.address, accountHomeLabel(home), home.id === openId && home.role === openRole ? 'Open now' : ''].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-small btn-ghost profile-home-remove"
            data-testid={`profile-home-remove-${home.id}-${home.role}`}
            onClick={() => {
              setError('');
              setPending(home);
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {error ? <p className="notice" data-testid="profile-home-error">{error}</p> : null}
      {pending ? (
        <Modal title={homeRemovalTitle(pending)} onClose={() => { if (!busy) setPending(null); }}>
          <h2>{homeRemovalTitle(pending)}</h2>
          <p data-testid="profile-home-confirm-copy">{homeRemovalCopy(pending)}</p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              data-testid="profile-home-confirm"
              disabled={busy}
              onClick={() => void confirmRemove()}
            >
              {busy ? 'Removing…' : homeRemovalConfirmLabel(pending)}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              data-testid="profile-home-keep"
              disabled={busy}
              onClick={() => setPending(null)}
            >
              Keep {pending.name}
            </button>
          </div>
          <p className="muted">{homeRemovalKind(pending) === 'delete' ? 'Removal is permanent.' : 'You can be invited again later.'}</p>
        </Modal>
      ) : null}
    </section>
  );
}
