import { useState } from 'react';
import { useStore } from '../lib/store';
import { eventRequestLabel, eventRequestStatusFromProposal, eventRequestStatusOf } from '../lib/eventRequest';
import type { Message, Visit } from '../lib/types';

export function EventRequestActions({
  visit,
  message,
  hideStatus = false,
}: {
  visit?: Visit;
  message?: Message;
  hideStatus?: boolean;
}) {
  const { state, respondToEventRequest } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const visitId = visit?.id ?? message?.proposal?.visitId ?? '';
  const current = visit ?? state.visits.find((row) => row.id === visitId);
  const cardStatus = message?.proposal?.kind === 'event_request'
    ? eventRequestStatusFromProposal(message.proposal)
    : null;
  const status = message?.proposal?.kind === 'event_request'
    ? cardStatus
    : current
      ? eventRequestStatusOf(current)
      : null;
  const canAnswer =
    state.persona === 'provider'
    && Boolean(current)
    && current?.spId === state.activeSpId
    && status === 'pending'
    && message?.proposal?.status !== 'canceled'
    && message?.proposal?.status !== 'superseded';

  if (!visitId || !status) return null;

  const answer = async (action: 'confirm' | 'reject') => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await respondToEventRequest(visitId, action);
    setBusy(false);
    if (!result.ok) setError(result.reason);
  };

  return (
    <div className="event-request-actions" data-testid="event-request-actions">
      {hideStatus ? null : <span className="chip" data-testid="event-request-status">{eventRequestLabel(status)}</span>}
      {canAnswer ? (
        <div className="cluster">
          <button
            type="button"
            className="btn btn-small"
            data-testid="event-request-confirm"
            disabled={busy}
            onClick={() => void answer('confirm')}
          >
            Confirm
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            data-testid="event-request-reject"
            disabled={busy}
            onClick={() => void answer('reject')}
          >
            Reject
          </button>
        </div>
      ) : null}
      {status === 'pending' && state.persona !== 'provider' ? (
        <p className="muted" style={{ margin: 0 }}>Waiting for the provider to confirm.</p>
      ) : null}
      {error ? <p className="notice notice-bad" style={{ margin: 0 }}>{error}</p> : null}
    </div>
  );
}
