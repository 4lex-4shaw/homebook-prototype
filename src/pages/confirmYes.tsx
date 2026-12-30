import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmedEmailGate } from '../components/ConfirmedEmailGate';
import { applyYes, confirmationPreview, confirmationYes, joinConfirmedHome, type ConfirmationPreview } from '../lib/confirmVisit';
import { sessionEmail } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import { stateFromInvite } from '../lib/inviteProfile';
import { phoneProblem } from '../lib/providers';
import { useOptionalStore } from '../lib/store';
import type { InviteProfile } from '../lib/types';

export function ConfirmYesPage() {
  return (
    <ConfirmedEmailGate>
      <ConfirmYesScreen />
    </ConfirmedEmailGate>
  );
}

function ConfirmYesScreen() {
  const { token = '' } = useParams();
  const store = useOptionalStore();
  const { openAccountHome } = useHousehold();
  const [session, setSession] = useState(false);
  const [preview, setPreview] = useState<ConfirmationPreview | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<InviteProfile | null>(null);

  useEffect(() => {
    void sessionEmail().then((email) => setSession(Boolean(email)));
  }, [preview?.status]);

  useEffect(() => {
    let stop = false;
    void confirmationPreview(token)
      .then((row) => {
        if (stop) return;
        if (row && row.status !== 'no' && row.status !== 'canceled') setPreview(row);
        else {
          setPreview(row);
          setMissing(true);
        }
      })
      .catch(() => {
        if (!stop) setMissing(true);
      });
    return () => {
      stop = true;
    };
  }, [token]);

  const localVisit = store?.state.visits.find((visit) => visit.confirmToken === token);
  const localAppointment = store?.state.appointments.find((row) => row.confirmToken === token);
  const localSummary = localVisit?.confirmSummary ?? localAppointment?.confirmSummary;
  const localRejected = localVisit?.eventStatus === 'rejected' || localVisit?.confirmStatus === 'no';
  const localConfirmed = !localRejected && (localVisit?.eventStatus === 'confirmed' || localVisit?.confirmStatus === 'yes' || localVisit?.status === 'scheduled' || localAppointment?.confirmStatus === 'yes');
  const localCancelled = localVisit?.status === 'cancelled';
  const localPending = !localRejected && Boolean((localVisit && localVisit.status === 'awaiting') || (localAppointment && localAppointment.confirmStatus === 'awaiting'));

  const yes = async () => {
    setBusy(true);
    setError('');
    try {
      const row = await confirmationYes(token).catch(() => null);
      if (row?.status === 'yes') {
        setPreview(row);
        if (row.profile) setDraft(row.profile);
        if (store) store.replaceState(applyYes(store.state, token));
        return;
      }
      if (row?.status === 'canceled') {
        setMissing(true);
        setPreview(row);
        setError('This confirmation link was canceled.');
        return;
      }
      if (row?.status === 'no') {
        setMissing(true);
        setPreview(row);
        setError('This confirmation link is no longer valid.');
        return;
      }
      if (localPending && store) {
        store.replaceState(applyYes(store.state, token));
        setPreview({ status: 'yes', summary: localSummary || 'Visit confirmed', profile: null });
        setMissing(false);
        return;
      }
      setError('This confirmation link isn’t valid.');
    } catch {
      if (localPending && store) {
        store.replaceState(applyYes(store.state, token));
        setPreview({ status: 'yes', summary: localSummary || 'Visit confirmed', profile: null });
        setMissing(false);
        return;
      }
      setError('Could not record the confirmation. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const decline = () => {
    if (localVisit && store) {
      store.cancelVisit(localVisit.id);
      setMissing(true);
      setError('This visit request was declined.');
    }
  };

  const canceled = preview?.status === 'canceled';
  const rejected = !canceled && (localRejected || (preview?.status === 'no' && Boolean(localVisit || localAppointment)));
  const dead = canceled || (missing && !localPending && !localConfirmed && !rejected) || preview?.status === 'no' || localCancelled || rejected;
  const summary = preview?.summary || (dead && !rejected && !canceled ? '' : localSummary);
  const confirmed = !rejected && !canceled && (preview?.status === 'yes' || localConfirmed);
  const profile = draft ?? (confirmed ? preview?.profile ?? null : null);
  const canConfirm = (preview?.status === 'pending' || localPending) && !dead && !confirmed;

  const saveProfile = () => {
    if (!profile) return;
    if (profile.name.trim().length < 2) {
      setError('Add your name.');
      return;
    }
    const opened = stateFromInvite(profile);
    if (profile.role === 'customer') {
      const phoneIssue = phoneProblem(profile.phone);
      if (phoneIssue) {
        setError(phoneIssue);
        return;
      }
    }
    if (!session) {
      setError('Sign in to keep this profile. This page will not start a separate home.');
      return;
    }
    void joinConfirmedHome(token)
      .then((home) => openAccountHome({
        id: home.id,
        name: home.name || opened.name,
        address: home.address || opened.address,
        phone: home.phone,
        role: home.role,
        sp_id: home.sp_id,
        recovery_key: null,
      }))
      .then(() => {
        window.location.hash = '#/sp';
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open the home.'));
  };

  const backTo = store?.state.persona === 'provider' ? '/sp/schedule' : '/schedule';

  return (
    <div className="onboard">
      <div className="onboard-card card stack">
        <Link to={backTo} className="v3-back" aria-label="Back">← Back to Schedule</Link>
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{canceled ? 'Canceled' : rejected ? 'Rejected' : confirmed ? 'Booked' : 'Confirm this visit'}</h1>
        {summary ? <p>{summary}</p> : null}
        {canceled ? <p className="muted">This confirmation link was canceled. Ask the homeowner for a new link.</p> : null}
        {rejected ? <p className="muted">This appointment was rejected. It is not booked.</p> : null}
        {dead && !summary && !rejected ? <p className="muted">This confirmation link isn’t valid.</p> : null}
        {dead && summary && !confirmed && !rejected && !canceled ? <p className="muted">This visit was changed or removed. Ask the homeowner for a new link.</p> : null}
        {error ? <p className="notice notice-bad">{error}</p> : null}
        {confirmed && !profile ? (
          <div className="stack">
            <p className="muted">This visit is booked on the schedule.</p>
            <div className="cluster">
              {localVisit ? <Link className="btn" to={`/visits/${localVisit.id}`}>Open visit</Link> : null}
              <Link className="btn btn-soft" to={backTo}>View schedule</Link>
            </div>
          </div>
        ) : null}
        {canConfirm ? (
          <div className="cluster">
            <button type="button" className="btn" disabled={busy} onClick={() => void yes()}>
              {busy ? 'Saving…' : 'Confirm visit'}
            </button>
            {localVisit ? (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={decline}>
                Decline
              </button>
            ) : null}
          </div>
        ) : null}
        {confirmed && profile ? (
          <div className="stack">
            <p className="muted">This visit is booked. Sign in with your account to open the customer’s home as a provider. This does not start a new home, and nothing was emailed.</p>
            {session ? <button type="button" className="btn" onClick={saveProfile}>Open this home</button> : <Link className="btn" to="/">Sign in</Link>}
          </div>
        ) : null}
      </div>
    </div>
  );
}

