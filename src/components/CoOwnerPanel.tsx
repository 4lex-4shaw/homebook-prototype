import { useState } from 'react';
import { InviteContactField } from './InviteContactField';
import { ShareActions } from './ShareActions';
import { useHousehold } from '../lib/householdContext';
import { inviteLiveCoOwner } from '../lib/inviteRemote';
import type { InviteChannel } from '../lib/inviteContact';
import { demoCoOwners, inviteCoOwner, readCoOwners, type CoOwnerInvite } from '../lib/coOwner';
import { inviteUrl } from '../lib/magicInvite';

export function CoOwnerPanel({ demo }: { demo: boolean }) {
  const { name: homeName } = useHousehold();
  const [rows, setRows] = useState<CoOwnerInvite[]>(() => (demo ? [...demoCoOwners(), ...readCoOwners()] : readCoOwners()));
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ contact: string; url: string; text: string } | null>(null);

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
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const local = inviteCoOwner({ name, contact, channel });
          if (typeof local === 'string') {
            setError(local);
            return;
          }
          setBusy(true);
          setError('');
          const finish = (url: string, noticeContact: string) => {
            setRows(demo ? [...demoCoOwners(), ...readCoOwners()] : readCoOwners());
            setShare({
              contact: noticeContact,
              url,
              text: `${name.trim()}, ${homeName || 'this home'} invited you to share Homebook as a co-owner.`,
            });
            setName('');
            setContact('');
          };
          if (demo) {
            finish(inviteUrl(`demo-co-${local.id}`), local.contact);
            setBusy(false);
            return;
          }
          void inviteLiveCoOwner({ name: local.name, contact: local.contact })
            .then((live) => finish(live.url, local.contact))
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The co-owner invite could not be sent.'))
            .finally(() => setBusy(false));
        }}
      >
        <label className="field">
          <span className="field-label">Co-owner name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <InviteContactField
          channel={channel}
          value={contact}
          onChannel={(next) => {
            setChannel(next);
            setContact('');
            setError('');
          }}
          onValue={setContact}
        />
        {error ? <p className="notice">{error}</p> : null}
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Invite co-owner'}</button>
      </form>
      {share ? (
        <div className="stack" data-testid="co-owner-share">
          {demo ? <p className="notice">Demo invite stays on this phone. Sign in to send a live co-owner link.</p> : <p className="notice">Co-owner invite saved. Send the link by text or email.</p>}
          <p className="muted" style={{ margin: 0 }}>{share.url}</p>
          <ShareActions contact={share.contact} subject="Homebook co-owner invite" text={share.text} url={share.url} />
        </div>
      ) : null}
    </section>
  );
}
