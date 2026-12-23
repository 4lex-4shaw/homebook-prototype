import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { applyYes, confirmationPreview, confirmationYes, joinConfirmedHome, type ConfirmationPreview } from '../lib/confirmVisit';
import { sessionEmail } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import { stateFromInvite } from '../lib/inviteProfile';
import { phoneProblem } from '../lib/providers';
import { useOptionalStore } from '../lib/store';
import type { InviteProfile } from '../lib/types';

export function ConfirmYesPage() {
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
        if (row && row.status !== 'no') setPreview(row);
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

  const localSummary = store?.state.visits.find((visit) => visit.confirmToken === token)?.confirmSummary
    ?? store?.state.appointments.find((row) => row.confirmToken === token)?.confirmSummary;

  const yes = async () => {
    setBusy(true);
    setError('');
    try {
      const row = await confirmationYes(token);
      if (row?.status === 'yes') {
        setPreview(row);
        if (row.profile) setDraft(row.profile);
        if (store) store.replaceState(applyYes(store.state, token));
        return;
      }
      if (row?.status === 'no') {
        setMissing(true);
        setPreview(row);
        setError('This confirmation link is no longer valid.');
        return;
      }
      setError('This confirmation link isn’t valid.');
    } catch {
      setError('Could not record the confirmation. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const dead = missing || preview?.status === 'no';
  const summary = preview?.summary || (dead ? '' : localSummary);
  const confirmed = preview?.status === 'yes';
  const profile = draft ?? (confirmed ? preview?.profile ?? null : null);
  const canConfirm = preview?.status === 'pending' && !dead;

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

  return (
    <div className="onboard">
      <div className="onboard-card card stack">
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{confirmed ? 'Booked' : 'Confirm this visit'}</h1>
        {summary ? <p>{summary}</p> : null}
        {missing && !summary ? <p className="muted">This confirmation link isn’t valid.</p> : null}
        {missing && summary && !confirmed ? <p className="muted">This visit was changed or removed. Ask the homeowner for a new link.</p> : null}
        {error ? <p className="notice notice-bad">{error}</p> : null}
        {confirmed && !profile ? (
          <div className="stack">
            <p className="muted">This visit is booked. Sign in to see it again in Homebook.</p>
            <Link className="btn" to="/">Sign in</Link>
          </div>
        ) : null}
        {canConfirm ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void yes()}>
            {busy ? 'Saving…' : 'Confirm'}
          </button>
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

