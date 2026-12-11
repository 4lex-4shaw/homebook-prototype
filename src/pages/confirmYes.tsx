import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { applyYes, confirmationPreview, confirmationYes, type ConfirmationPreview } from '../lib/confirmVisit';
import { useHousehold } from '../lib/householdContext';
import { stateFromInvite } from '../lib/inviteProfile';
import { TRADES } from '../lib/providers';
import { useOptionalStore } from '../lib/store';
import type { InviteProfile, PreferredContact, TradeId } from '../lib/types';

export function ConfirmYesPage() {
  const { token = '' } = useParams();
  const store = useOptionalStore();
  const { mode, startHome } = useHousehold();
  const [preview, setPreview] = useState<ConfirmationPreview | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<InviteProfile | null>(null);

  useEffect(() => {
    let stop = false;
    void confirmationPreview(token)
      .then((row) => {
        if (stop) return;
        if (row) setPreview(row);
        else setMissing(true);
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
      if (store && (store.state.visits.some((visit) => visit.confirmToken === token && visit.status === 'awaiting') || store.state.appointments.some((row) => row.confirmToken === token && row.confirmStatus === 'awaiting'))) {
        store.replaceState(applyYes(store.state, token));
        setPreview({ status: 'yes', summary: localSummary || 'This appointment', profile: null });
        return;
      }
      setError('This confirmation link isn’t valid.');
    } catch {
      setError('Could not record the confirmation. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const summary = preview?.summary || localSummary;
  const confirmed = preview?.status === 'yes';
  const profile = draft ?? (confirmed ? preview?.profile ?? null : null);

  const saveProfile = () => {
    if (!profile) return;
    if (profile.name.trim().length < 2) {
      setError('Add your name.');
      return;
    }
    const opened = stateFromInvite(profile);
    try {
      startHome({ name: opened.name || profile.name, address: opened.address, initial: opened.state });
      window.location.hash = opened.providerId ? `#/providers/${opened.providerId}` : '#/';
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not open Homebook.');
    }
  };

  return (
    <div className="confirm-screen">
      <section className="confirm-card">
        <p className="kicker">Homebook</p>
        <div className={`confirm-mark${confirmed ? ' is-booked' : ''}`} aria-hidden>
          {confirmed ? (
            <svg viewBox="0 0 24 24" width="30" height="30">
              <path d="M5 12.5 9.2 17 19 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="28" height="28">
              <rect x="4" y="5" width="16" height="15" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M8 3.5v3M16 3.5v3M4 9.5h16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          )}
        </div>
        <h1>{confirmed ? 'Booked' : 'Confirm this appointment'}</h1>
        {summary ? <p className="confirm-summary">{summary}</p> : null}
        {!summary && !missing ? <p className="muted">Opening the appointment…</p> : null}
        {missing && !summary ? <p className="notice notice-bad">This confirmation link isn’t valid.</p> : null}
        {error ? <p className="notice notice-bad">{error}</p> : null}
        {confirmed && !profile ? <p className="muted">This appointment is on the calendar.</p> : null}
        {!confirmed && summary ? (
          <button type="button" className="btn confirm-go" disabled={busy} onClick={() => void yes()}>
            {busy ? 'Saving…' : 'Confirm appointment'}
          </button>
        ) : null}
        {confirmed && profile && mode === 'choose' ? (
          <ProfilePrompt profile={profile} onChange={setDraft} onSave={saveProfile} />
        ) : null}
        {confirmed && profile && mode !== 'choose' ? (
          <p className="muted">This appointment is booked. {profile.invitedBy} already started {profile.name}’s profile.</p>
        ) : null}
      </section>
    </div>
  );
}

function ProfilePrompt({
  profile,
  onChange,
  onSave,
}: {
  profile: InviteProfile;
  onChange: (next: InviteProfile) => void;
  onSave: () => void;
}) {
  const set = (patch: Partial<InviteProfile>) => onChange({ ...profile, ...patch });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <h2 style={{ margin: 0 }}>Complete your Homebook profile</h2>
      <p className="muted">
        {profile.invitedBy} already filled in what they know. Add anything that’s blank, then open it in the app.
      </p>
      <label className="field">
        <span className="field-label">Name</span>
        <input value={profile.name} onChange={(event) => set({ name: event.target.value })} required />
      </label>
      {profile.role === 'cleaner' ? (
        <>
          <label className="field">
            <span className="field-label">Company</span>
            <input value={profile.company} onChange={(event) => set({ company: event.target.value, homeName: event.target.value || profile.name })} />
          </label>
          <label className="field">
            <span className="field-label">Trade</span>
            <select value={profile.trade} onChange={(event) => set({ trade: event.target.value as TradeId })}>
              {TRADES.map((trade) => (
                <option key={trade.id} value={trade.id}>{trade.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Service area</span>
            <input value={profile.serviceArea} onChange={(event) => set({ serviceArea: event.target.value, address: event.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Website</span>
            <input value={profile.website} onChange={(event) => set({ website: event.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Notes</span>
            <textarea value={profile.notes} onChange={(event) => set({ notes: event.target.value })} />
          </label>
        </>
      ) : (
        <>
          <label className="field">
            <span className="field-label">Home name</span>
            <input value={profile.homeName} onChange={(event) => set({ homeName: event.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Address</span>
            <input value={profile.address} onChange={(event) => set({ address: event.target.value })} />
          </label>
        </>
      )}
      <label className="field">
        <span className="field-label">Phone</span>
        <input value={profile.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Email</span>
        <input type="email" value={profile.email} onChange={(event) => set({ email: event.target.value })} />
      </label>
      {profile.role === 'cleaner' ? (
        <label className="field">
          <span className="field-label">Preferred contact</span>
          <select value={profile.preferredContact} onChange={(event) => set({ preferredContact: event.target.value as PreferredContact })}>
            <option value="text">Text</option>
            <option value="phone">Phone</option>
            <option value="email">Email</option>
          </select>
        </label>
      ) : null}
      <button className="btn" type="submit">Save and open Homebook</button>
    </form>
  );
}
