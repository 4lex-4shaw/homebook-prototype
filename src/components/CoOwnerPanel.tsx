import { useEffect, useState } from 'react';
import { InviteContactField } from './InviteContactField';
import { InviteSmsNotice } from './InviteSmsNotice';
import { ShareActions } from './ShareActions';
import { useHousehold } from '../lib/householdContext';
import { inviteLiveCoOwner, listLiveCoOwnerInvites, revokeLiveCoOwnerInvite } from '../lib/inviteRemote';
import type { InviteChannel } from '../lib/inviteContact';
import { coOwnerInviteProblem, demoCoOwners, inviteCoOwner, readCoOwners, type CoOwnerInvite } from '../lib/coOwner';
import { smsInviteNotice } from '../lib/inviteSms';
import { inviteUrl } from '../lib/magicInvite';

export function CoOwnerPanel({ demo }: { demo: boolean }) {
  const { name: homeName } = useHousehold();
  const [rows, setRows] = useState<CoOwnerInvite[]>(() => (demo ? [...demoCoOwners(), ...readCoOwners()] : []));
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [texted, setTexted] = useState(false);
  const [smsError, setSmsError] = useState('');
  const [share, setShare] = useState<{ contact: string; url: string; text: string } | null>(null);
  const [cancelling, setCancelling] = useState('');

  const loadLiveInvites = () => listLiveCoOwnerInvites().then((live) => {
    setRows(live);
    return live;
  });

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    void listLiveCoOwnerInvites()
      .then((live) => {
        if (!cancelled) setRows(live);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : 'Pending co-owner invites could not be loaded.');
      });
    return () => {
      cancelled = true;
    };
  }, [demo]);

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
          {!demo && row.status === 'pending' ? (
            <button
              type="button"
              className="btn btn-small btn-ghost co-owner-cancel"
              disabled={cancelling === row.id}
              onClick={() => {
                setCancelling(row.id);
                setError('');
                void revokeLiveCoOwnerInvite(row.id)
                  .then(() => loadLiveInvites())
                  .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The co-owner invite could not be cancelled.'))
                  .finally(() => setCancelling(''));
              }}
            >
              Cancel
            </button>
          ) : null}
        </div>
      ))}
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const finish = (url: string, noticeContact: string, line: string, sentText = false, sendError = '') => {
            setShare({
              contact: noticeContact,
              url,
              text: `${name.trim()}, ${homeName || 'this home'} invited you to share Homebook as a co-owner.`,
            });
            setNotice(line);
            setTexted(sentText);
            setSmsError(sendError);
            setName('');
            setContact('');
          };
          if (demo) {
            const local = inviteCoOwner({ name, contact, channel });
            if (typeof local === 'string') {
              setError(local);
              return;
            }
            setBusy(true);
            setError('');
            setRows([...demoCoOwners(), ...readCoOwners()]);
            finish(inviteUrl(`demo-co-${local.id}`), local.contact, 'Demo invite stays on this phone. Sign in to send a live co-owner link.');
            setBusy(false);
            return;
          }
          const problem = coOwnerInviteProblem({ name, contact, channel });
          if (problem) {
            setError(problem);
            return;
          }
          const inviteName = name.trim();
          const inviteContact = contact.trim();
          setBusy(true);
          setError('');
          void inviteLiveCoOwner({ name: inviteName, contact: inviteContact, homeName })
            .then(async (live) => {
              const email = channel === 'email' || inviteContact.includes('@');
              const line = !email
                ? smsInviteNotice({ texted: live.texted, smsError: live.smsError, phone: inviteContact })
                : live.emailed
                  ? `Email sent to ${inviteContact}`
                  : live.emailError
                    ? `Invite saved. Email did not send: ${live.emailError}`
                    : 'Invite saved. Copy the link or open Mail to send it.';
              await loadLiveInvites();
              finish(live.url, inviteContact, line, !email && live.texted, !email ? live.smsError : '');
            })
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
          {!demo && share.contact && !share.contact.includes('@') ? (
            <div data-testid="co-owner-notice">
              <InviteSmsNotice texted={texted} smsError={smsError} phone={share.contact} />
            </div>
          ) : notice ? <p className="notice" data-testid="co-owner-notice">{notice}</p> : null}
          <p className="muted invite-url-text" data-testid="invite-url-text">{share.url}</p>
          <ShareActions contact={share.contact} subject="Homebook co-owner invite" text={share.text} url={share.url} />
        </div>
      ) : null}
    </section>
  );
}
