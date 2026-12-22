import { useState } from 'react';
import { ISSUE_ROOMS } from '../lib/restock';
import { useStore } from '../lib/store';
import type { IssueKind, IssueUrgency } from '../lib/types';
import { Modal } from './ui';

export function RestockSheet({
  visitId,
  initialKind = null,
  onClose,
}: {
  visitId?: string;
  initialKind?: IssueKind | null;
  onClose: () => void;
}) {
  const { flagHouseIssue } = useStore();
  const [kind, setKind] = useState<IssueKind | null>(initialKind);
  const [room, setRoom] = useState('Kitchen');
  const [urgency, setUrgency] = useState<IssueUrgency>('soon');
  const [note, setNote] = useState('');

  return (
    <Modal title="House flag" onClose={onClose}>
      <div className="stack" data-testid="restock-sheet">
        {!kind ? (
          <>
            <h2 style={{ margin: 0 }}>What should the house know?</h2>
            <button type="button" className="btn" onClick={() => setKind('restock')}>Running low</button>
            <button type="button" className="btn btn-ghost" onClick={() => setKind('issue')}>Report issue</button>
          </>
        ) : (
          <>
            <h2 style={{ margin: 0 }}>{kind === 'restock' ? 'Running low' : 'Report issue'}</h2>
            <div className="cluster">
              {ISSUE_ROOMS.map((item) => (
                <button key={item} type="button" className={`chip-button${room === item ? ' chip-on' : ''}`} onClick={() => setRoom(item)}>
                  {item}
                </button>
              ))}
            </div>
            <div className="cluster">
              {(['soon', 'today', 'urgent'] as IssueUrgency[]).map((item) => (
                <button key={item} type="button" className={`chip-button${urgency === item ? ' chip-on' : ''}`} onClick={() => setUrgency(item)}>
                  {item === 'soon' ? 'Soon' : item === 'today' ? 'Today' : 'Urgent'}
                </button>
              ))}
            </div>
            <label className="field">
              <span className="field-label">Note</span>
              <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional" />
            </label>
            <button
              type="button"
              className="btn"
              data-testid="send-flag"
              onClick={() => {
                flagHouseIssue({ kind, room, urgency, note, visitId });
                onClose();
              }}
            >
              Send
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
