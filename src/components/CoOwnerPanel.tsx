import { useState } from 'react';
import { demoCoOwners, inviteCoOwner, readCoOwners, type CoOwnerInvite } from '../lib/coOwner';

export function CoOwnerPanel({ demo }: { demo: boolean }) {
  const [rows, setRows] = useState<CoOwnerInvite[]>(() => (demo ? [...demoCoOwners(), ...readCoOwners()] : readCoOwners()));
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');

  return (
    <section className="card stack" data-testid="co-owner-panel">
      <p className="kicker">Co-owners</p>
      <h2 style={{ margin: 0 }}>Share the home</h2>
      <p className="muted" style={{ margin: 0 }}>A co-owner can manage notes, visits, helpers, the vault, guest passes, and inbox threads. Helpers stay limited to their own visits.</p>
      {rows.map((row) => (
        <div key={row.id} className="split">
          <div>
            <strong>{row.name}</strong>
            <div className="muted">{row.contact} · {row.status === 'active' ? 'Co-owner' : 'Invite sent'}</div>
          </div>
        </div>
      ))}
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          const result = inviteCoOwner({ name, contact });
          if (typeof result === 'string') {
            setError(result);
            return;
          }
          setRows(demo ? [...demoCoOwners(), ...readCoOwners()] : readCoOwners());
          setName('');
          setContact('');
          setError('');
        }}
      >
        <label className="field">
          <span className="field-label">Co-owner name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Phone or email</span>
          <input value={contact} onChange={(event) => setContact(event.target.value)} />
        </label>
        {error ? <p className="notice">{error}</p> : null}
        <button className="btn" type="submit">Invite co-owner</button>
      </form>
    </section>
  );
}
