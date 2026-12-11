import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { applyYes, confirmationPreview, confirmationYes, type ConfirmationPreview } from '../lib/confirmVisit';
import { useOptionalStore } from '../lib/store';

export function ConfirmYesPage() {
  const { token = '' } = useParams();
  const store = useOptionalStore();
  const [preview, setPreview] = useState<ConfirmationPreview | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
        if (store) store.replaceState(applyYes(store.state, token));
        return;
      }
      if (store && (store.state.visits.some((visit) => visit.confirmToken === token && visit.status === 'awaiting') || store.state.appointments.some((row) => row.confirmToken === token && row.confirmStatus === 'awaiting'))) {
        store.replaceState(applyYes(store.state, token));
        setPreview({ status: 'yes', summary: localSummary || 'This appointment' });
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
        {confirmed ? <p className="muted">This appointment is on the calendar.</p> : null}
        {!confirmed && summary ? (
          <button type="button" className="btn confirm-go" disabled={busy} onClick={() => void yes()}>
            {busy ? 'Saving…' : 'Confirm appointment'}
          </button>
        ) : null}
      </section>
    </div>
  );
}
