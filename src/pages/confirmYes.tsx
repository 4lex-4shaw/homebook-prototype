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
    <div className="onboard">
      <div className="onboard-card card stack">
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{confirmed ? 'Booked' : 'Confirm this visit'}</h1>
        {summary ? <p>{summary}</p> : null}
        {missing && !summary ? <p className="muted">This confirmation link isn’t valid.</p> : null}
        {error ? <p className="notice notice-bad">{error}</p> : null}
        {confirmed ? <p className="muted">This visit is booked.</p> : null}
        {!confirmed && summary ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void yes()}>
            {busy ? 'Saving…' : 'Confirm'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
