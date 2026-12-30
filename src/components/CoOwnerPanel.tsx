import { useEffect, useState } from 'react';
import { InviteContactField } from './InviteContactField';
import { InviteQrReady } from './InviteQrReady';
import { InviteSmsNotice } from './InviteSmsNotice';
import { SenderPhoneGate } from './SenderPhoneGate';
import { ShareActions } from './ShareActions';
import { PhotoAvatar } from './V3Header';
import { useHousehold } from '../lib/householdContext';
import { savedCustomerPhone } from '../lib/customerPhone';
import { inviteLiveCoOwner, leaveLiveCoOwner, listLiveCoOwnerInvites, removeLiveCoOwner, revokeLiveCoOwnerInvite, sessionUserId } from '../lib/inviteRemote';
import { type InviteChannel } from '../lib/inviteContact';
import { coOwnerDisplayContact, coOwnerInviteProblem, demoOwners, formatJoinedDate, inviteCoOwner, readCoOwners, type CoOwnerInvite } from '../lib/coOwner';
import { loadLiveHomeOwners, notifyHomeOwnersChanged, watchForeground, watchHomeOwnerMemberships } from '../lib/homeOwners';
import { readMeta } from '../lib/householdCache';
import { homeIdFilter, watchHomeTables } from '../lib/homeRealtime';
import {
  emailBlockedNotice,
  emailOpenedNotice,
  emailSentNotice,
  inviteContactLabel,
  pendingInviteLabel,
  whatsappInviteNotice,
  whatsappOpenedNotice,
} from '../lib/inviteSms';
import { coOwnerInviteShareText, resolveInviteSender } from '../lib/inviteSender';
import { inviteUrl, makeMagicInvite, saveMagicInvite } from '../lib/magicInvite';
import { beginInviteHandoff, cancelInviteHandoff, finishInviteHandoff, inviteChannelHref, type InviteHandoff } from '../lib/openInviteChannel';
import { INVITE_NEEDS_PHONE_COPY, knownAccountPhone } from '../lib/signupPhone';

export function CoOwnerPanel({ demo }: { demo: boolean }) {
  const { name: homeName, leaveHome, phone, savePhone, epoch } = useHousehold();
  const homeId = demo ? '' : (readMeta()?.homeId ?? '');
  const [senderPhone, setSenderPhone] = useState(() => knownAccountPhone({ homePhone: phone }));
  const [pending, setPending] = useState<CoOwnerInvite[]>(() => (demo ? readCoOwners() : []));
  const [accepted, setAccepted] = useState<CoOwnerInvite[]>(() => (demo ? demoOwners() : []));
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('whatsapp');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [share, setShare] = useState<{ contact: string; delivery: InviteChannel; url: string; text: string; name: string } | null>(null);
  const [cancelling, setCancelling] = useState('');
  const [removing, setRemoving] = useState('');
  const [selfId, setSelfId] = useState('');
  const [shareOpened, setShareOpened] = useState(false);

  const loadLive = async () => {
    const startedHomeId = readMeta()?.homeId ?? '';
    const [invites, owners, userId] = await Promise.all([
      listLiveCoOwnerInvites(),
      loadLiveHomeOwners({ phone: senderPhone || phone }),
      sessionUserId().catch(() => ''),
    ]);
    if ((readMeta()?.homeId ?? '') !== startedHomeId) return { invites, owners };
    setPending(invites);
    setAccepted(owners);
    if (userId) setSelfId(userId);
    notifyHomeOwnersChanged();
    return { invites, owners };
  };

  useEffect(() => {
    if (!share) return;
    document.querySelector('[data-testid="co-owner-share"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [share]);

  useEffect(() => {
    if (demo) {
      setPending(readCoOwners());
      setAccepted(demoOwners());
      return;
    }
    let cancelled = false;
    setPending([]);
    setAccepted([]);
    const refresh = () => {
      void Promise.all([loadLive(), sessionUserId()])
        .then(([, userId]) => {
          if (!cancelled) {
            setSelfId(userId);
            setError('');
          }
        })
        .catch((caught: unknown) => {
          if (!cancelled) setError(caught instanceof Error ? caught.message : 'Owners could not be loaded.');
        });
    };
    refresh();
    const stop = watchForeground(() => {
      if (!cancelled) refresh();
    });
    const stopMemberships = watchHomeOwnerMemberships(homeId, () => {
      if (!cancelled) refresh();
    });
    const stopInvites = homeId
      ? watchHomeTables(`magic-invites-${homeId}`, [{ table: 'magic_invites', filter: homeIdFilter(homeId) }], () => {
        if (!cancelled) refresh();
      })
      : { unsubscribe: () => undefined };
    return () => {
      cancelled = true;
      stop();
      stopMemberships();
      stopInvites.unsubscribe();
    };
  }, [demo, epoch, homeId]);

  const submitInvite = async (handoff: InviteHandoff) => {
    const inviteContact = channel === 'qr' || channel === 'link' ? '' : contact.trim();
    const inviteNameForShare = name.trim() || 'Owner';
    const finish = (url: string, noticeContact: string, line: string, sender: string, opened: boolean) => {
      setShare({
        contact: noticeContact,
        delivery: channel,
        url,
        text: coOwnerInviteShareText(sender),
        name: inviteNameForShare,
      });
      setNotice(line);
      setShareOpened(opened);
      setName('');
      setContact('');
    };
    const shareAfterCreate = async (url: string, sender: string, emailed: boolean, emailError: string) => {
      if (channel === 'qr' || channel === 'link') {
        finish(url, inviteContact, channel === 'link'
          ? `Share link ready for ${inviteNameForShare}. They can open it to join.`
          : `QR invite ready for ${inviteNameForShare}. They can scan the code to open it.`, sender, true);
        return;
      }
      if (channel === 'email' && emailed) {
        cancelInviteHandoff(handoff);
        finish(url, inviteContact, emailSentNotice(inviteContact), sender, true);
        return;
      }
      const result = await finishInviteHandoff(handoff, inviteChannelHref({
        channel,
        contact: inviteContact,
        subject: 'Homebook owner invite',
        text: coOwnerInviteShareText(sender),
        url,
      }));
      const opened = result === 'opened';
      const line = channel === 'whatsapp'
        ? (opened ? whatsappOpenedNotice(inviteContact) : whatsappInviteNotice(inviteContact))
        : opened
          ? emailOpenedNotice(inviteContact)
          : emailBlockedNotice(inviteContact, emailError);
      finish(url, inviteContact, line, sender, opened);
    };

    if (demo) {
      const local = inviteCoOwner({ name, contact: inviteContact, channel });
      if (typeof local === 'string') {
        cancelInviteHandoff(handoff);
        setError(local);
        return;
      }
      setBusy(true);
      setError('');
      setPending(readCoOwners());
      setAccepted(demoOwners());
      try {
        const token = `demo-co-${local.id}`;
        saveMagicInvite(makeMagicInvite({
          homeName: homeName || 'Home',
          address: '',
          helperName: inviteNameForShare,
          role: 'co_owner',
          language: 'en',
          contact: inviteContact,
          token,
          inviteKind: 'co_owner',
          delivery: channel === 'qr' || channel === 'link' || channel === 'email' || channel === 'whatsapp' ? channel : 'whatsapp',
        }));
        const sender = await resolveInviteSender({ demo: true });
        await shareAfterCreate(inviteUrl(token), sender, false, '');
      } finally {
        setBusy(false);
      }
      return;
    }

    const inviteName = name.trim() || 'Owner';
    setBusy(true);
    setError('');
    try {
      const live = await inviteLiveCoOwner({ name: inviteName, contact: inviteContact, homeName, channel });
      await loadLive();
      const sender = await resolveInviteSender({ demo: false });
      await shareAfterCreate(live.url, sender, live.emailed, live.emailError);
    } catch (caught: unknown) {
      cancelInviteHandoff(handoff);
      setError(caught instanceof Error ? caught.message : 'The owner invite could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack" data-testid="co-owner-panel">
      <p className="kicker">Owners</p>
      <h2 style={{ margin: 0 }}>Share the home</h2>
      <p className="muted" style={{ margin: 0 }}>Every owner has identical access to manage notes, visits, providers, the vault, guest passes, and inbox threads, and can delete or transfer this home. Providers stay limited to their own visits.</p>
      <div className="stack" data-testid="co-owner-accepted-list">
        <h3 style={{ margin: 0 }}>Owners</h3>
        {accepted.length === 0 ? <p className="muted" style={{ margin: 0 }}>No owners yet.</p> : null}
        {accepted.map((row) => (
          <div key={row.id} className="split co-owner-row" data-testid="co-owner-accepted-row">
            <div className="person">
              <PhotoAvatar
                name={row.name}
                src={demo && row.id === 'owner-alex' ? `${import.meta.env.BASE_URL}avatars/alex.svg` : undefined}
                emoji={demo ? (row.id === 'owner-alex' ? '🧑🏻' : '👩🏻') : undefined}
                tone="sage"
                size={36}
              />
              <div>
                <strong>{row.name}</strong>
                <div className="muted">{[coOwnerDisplayContact(row), formatJoinedDate(row.joinedAt || row.createdAt)].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            <div className="cluster co-owner-actions">
              <span className="chip chip-ok">Owner</span>
              {!demo && row.userId && row.userId === selfId && accepted.length > 1 ? (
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
              {!demo && row.userId && row.userId !== selfId && accepted.length > 1 ? (
                <button
                  type="button"
                  className="btn btn-small btn-ghost co-owner-cancel"
                  disabled={removing === row.userId}
                  onClick={() => {
                    if (!window.confirm(`Remove ${row.name} as an owner? They lose access to this home, including door codes.`)) return;
                    setRemoving(row.userId ?? '');
                    setError('');
                    void removeLiveCoOwner(row.userId ?? '')
                      .then(() => loadLive())
                      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The owner could not be removed.'))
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
              <div className="muted">{inviteContactLabel(row.contact, row.delivery)} · {pendingInviteLabel(row.contact, row.delivery)}</div>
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
                    .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The owner invite could not be cancelled.'))
                    .finally(() => setCancelling(''));
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {!demo && channel !== 'qr' && channel !== 'link' && !savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone) ? (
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
          const problem = coOwnerInviteProblem({ name, contact, channel });
          if (problem) {
            setError(problem);
            return;
          }
          if (channel !== 'qr' && channel !== 'link' && !demo && !savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone)) {
            setError(INVITE_NEEDS_PHONE_COPY);
            return;
          }
          const handoff = beginInviteHandoff(channel);
          void submitInvite(handoff);
        }}
      >
        <label className="field">
          <span className="field-label">Owner name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <InviteContactField
          channel={channel}
          value={contact}
          includeQr
          includeLink
          onChannel={(next) => {
            setChannel(next);
            setContact('');
            setError('');
          }}
          onValue={setContact}
        />
        {error ? <p className="notice">{error}</p> : null}
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Invite Co-Owner'}</button>
      </form>
      )}
      {share ? (
        <div className="stack" data-testid="co-owner-share">
          {share.delivery === 'qr' || share.delivery === 'link' ? (
            <InviteQrReady url={share.url} name={share.name} kind={share.delivery} />
          ) : share.contact && !share.contact.includes('@') ? (
            <div data-testid="co-owner-notice">
              <InviteSmsNotice phone={share.contact} opened={shareOpened} />
            </div>
          ) : notice ? <p className="notice" data-testid="co-owner-notice">{notice}</p> : null}
          {demo ? <p className="muted">Demo invite stays on this phone. Sign in to send a live owner link.</p> : null}
          {share.delivery === 'qr' || share.delivery === 'link' ? null : (
            <>
              <p className="muted invite-url-text" data-testid="invite-url-text">{share.url}</p>
              <ShareActions
                contact={share.contact}
                subject="Homebook owner invite"
                text={share.text}
                url={share.url}
                onWhatsApp={() => setShareOpened(true)}
                onEmail={() => setShareOpened(true)}
              />
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
