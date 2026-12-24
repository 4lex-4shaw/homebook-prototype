import { useEffect, useState } from 'react';
import { InviteContactField } from './InviteContactField';
import { InviteSmsNotice } from './InviteSmsNotice';
import { SenderPhoneGate } from './SenderPhoneGate';
import { ShareActions } from './ShareActions';
import { useHousehold } from '../lib/householdContext';
import { savedCustomerPhone } from '../lib/customerPhone';
import { inviteLiveCoOwner, leaveLiveCoOwner, listLiveCoOwnerInvites, listLiveCoOwners, removeLiveCoOwner, revokeLiveCoOwnerInvite, sessionUserId } from '../lib/inviteRemote';
import type { InviteChannel } from '../lib/inviteContact';
import { coOwnerDisplayContact, coOwnerInviteProblem, demoCoOwners, formatJoinedDate, inviteCoOwner, readCoOwners, type CoOwnerInvite } from '../lib/coOwner';
import { pendingInviteLabel, whatsappInviteNotice } from '../lib/inviteSms';
import { coOwnerInviteShareText, resolveInviteSender } from '../lib/inviteSender';
import { inviteUrl } from '../lib/magicInvite';
import { INVITE_NEEDS_PHONE_COPY, knownAccountPhone } from '../lib/signupPhone';

function watchForeground(onVisible: () => void): () => void {
  const onFocus = () => onVisible();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') onVisible();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export function CoOwnerPanel({ demo }: { demo: boolean }) {
  const { name: homeName, leaveHome, phone, savePhone } = useHousehold();
  const [senderPhone, setSenderPhone] = useState(() => knownAccountPhone({ homePhone: phone }));
  const [pending, setPending] = useState<CoOwnerInvite[]>(() => (demo ? readCoOwners() : []));
  const [accepted, setAccepted] = useState<CoOwnerInvite[]>(() => (demo ? demoCoOwners() : []));
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('whatsapp');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [share, setShare] = useState<{ contact: string; url: string; text: string } | null>(null);
  const [cancelling, setCancelling] = useState('');
  const [removing, setRemoving] = useState('');
  const [selfId, setSelfId] = useState('');
  const [whatsappOpened, setWhatsappOpened] = useState(false);

  const loadLive = async () => {
    const [invites, owners] = await Promise.all([listLiveCoOwnerInvites(), listLiveCoOwners()]);
    setPending(invites);
    setAccepted(owners);
    return { invites, owners };
  };

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    const refresh = () => {
      void Promise.all([loadLive(), sessionUserId()])
        .then(([, userId]) => {
          if (!cancelled) {
            setSelfId(userId);
            setError('');
          }
        })
        .catch((caught: unknown) => {
          if (!cancelled) setError(caught instanceof Error ? caught.message : 'Co-owners could not be loaded.');
        });
    };
    refresh();
    const stop = watchForeground(() => {
      if (!cancelled) refresh();
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [demo]);

  return (
    <section className="card stack" data-testid="co-owner-panel">
      <p className="kicker">Co-owners</p>
      <h2 style={{ margin: 0 }}>Share the home</h2>
      <p className="muted" style={{ margin: 0 }}>A co-owner can manage notes, visits, helpers, the vault, guest passes, and inbox threads, and can delete or transfer this home. Helpers stay limited to their own visits.</p>
      <div className="stack" data-testid="co-owner-accepted-list">
        <h3 style={{ margin: 0 }}>Co-owners</h3>
        {accepted.length === 0 ? <p className="muted" style={{ margin: 0 }}>No co-owners yet.</p> : null}
        {accepted.map((row) => (
          <div key={row.id} className="split co-owner-row" data-testid="co-owner-accepted-row">
            <div>
              <strong>{row.name}</strong>
              <div className="muted">{[coOwnerDisplayContact(row), formatJoinedDate(row.joinedAt || row.createdAt)].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="cluster co-owner-actions">
              <span className="chip chip-ok">Co-owner</span>
              {!demo && row.userId && row.userId === selfId ? (
                <button
                  type="button"
                  className="btn btn-small btn-ghost co-owner-cancel"
                  disabled={removing === row.userId}
                  onClick={() => {
                    if (!window.confirm('Leave this home? You will lose access, including door codes, until someone invites you again.')) return;
                    setRemoving(row.userId ?? '');
                    setError('');
                    void leaveLiveCoOwner()
                      .then(() => leaveHome('You left this home.'))
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'You could not leave this home.'))
                      .finally(() => setRemoving(''));
                  }}
                >
                  Leave home
                </button>
              ) : null}
              {!demo && row.userId && row.userId !== selfId ? (
                <button
                  type="button"
                  className="btn btn-small btn-ghost co-owner-cancel"
                  disabled={removing === row.userId}
                  onClick={() => {
                    if (!window.confirm(`Remove ${row.name} as a co-owner? They lose access to this home, including door codes.`)) return;
                    setRemoving(row.userId ?? '');
                    setError('');
                    void removeLiveCoOwner(row.userId ?? '')
                      .then(() => loadLive())
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The co-owner could not be removed.'))
                      .finally(() => setRemoving(''));
                  }}
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className="stack" data-testid="co-owner-pending-list">
        <h3 style={{ margin: 0 }}>Pending invites</h3>
        {pending.length === 0 ? <p className="muted" style={{ margin: 0 }}>No pending invites.</p> : null}
        {pending.map((row) => (
          <div key={row.id} className="split co-owner-row" data-testid="co-owner-pending-row">
            <div>
              <strong>{row.name}</strong>
              <div className="muted">{row.contact} · {pendingInviteLabel(row.contact)}</div>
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
                    .then(() => loadLive())
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The co-owner invite could not be cancelled.'))
                    .finally(() => setCancelling(''));
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {!demo && !savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone) ? (
        <SenderPhoneGate
          onSaved={(saved) => {
            savePhone(saved);
            setSenderPhone(saved);
            setError('');
          }}
        />
      ) : (
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const finish = (url: string, noticeContact: string, line: string, sender: string) => {
            setShare({
              contact: noticeContact,
              url,
              text: coOwnerInviteShareText(sender),
            });
            setNotice(line);
            setWhatsappOpened(false);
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
            setPending(readCoOwners());
            setAccepted(demoCoOwners());
            void resolveInviteSender({ demo: true })
              .then((sender) => {
                finish(inviteUrl(`demo-co-${local.id}`), local.contact, 'Demo invite stays on this phone. Sign in to send a live co-owner link.', sender);
              })
              .finally(() => setBusy(false));
            return;
          }
          const problem = coOwnerInviteProblem({ name, contact, channel });
          if (problem) {
            setError(problem);
            return;
          }
          if (!savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone)) {
            setError(INVITE_NEEDS_PHONE_COPY);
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
                ? whatsappInviteNotice(inviteContact)
                : live.emailed
                  ? `Email sent to ${inviteContact}`
                  : live.emailError
                    ? `Invite saved. Email did not send: ${live.emailError}`
                    : 'Invite saved. Copy the link or open Mail to send it.';
              await loadLive();
              const sender = await resolveInviteSender({ demo: false });
              finish(live.url, inviteContact, line, sender);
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
      )}
      {share ? (
        <div className="stack" data-testid="co-owner-share">
          {!demo && share.contact && !share.contact.includes('@') ? (
            <div data-testid="co-owner-notice">
              <InviteSmsNotice phone={share.contact} opened={whatsappOpened} />
            </div>
          ) : notice ? <p className="notice" data-testid="co-owner-notice">{notice}</p> : null}
          <p className="muted invite-url-text" data-testid="invite-url-text">{share.url}</p>
          <ShareActions
            contact={share.contact}
            subject="Homebook co-owner invite"
            text={share.text}
            url={share.url}
            onWhatsApp={() => setWhatsappOpened(true)}
          />
        </div>
      ) : null}
    </section>
  );
}
