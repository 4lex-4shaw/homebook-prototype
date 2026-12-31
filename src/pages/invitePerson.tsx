import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { InviteContactField } from '../components/InviteContactField';
import { SmsConsent } from '../components/SmsConsent';
import { InviteQrReady } from '../components/InviteQrReady';
import { InviteSmsNotice } from '../components/InviteSmsNotice';
import { SenderPhoneGate } from '../components/SenderPhoneGate';
import { ShareActions } from '../components/ShareActions';
import { PageHeader, useToast } from '../components/ui';
import { listAccountHomes, type AccountHome } from '../lib/account';
import { savedCustomerPhone } from '../lib/customerPhone';
import { useHousehold } from '../lib/householdContext';
import { type InviteChannel } from '../lib/inviteContact';
import { createLiveAccountInvite, inviteLiveCoOwner, listLiveSentInvites, revokeLiveAccountInvite, sessionUserId } from '../lib/inviteRemote';
import { watchHomeTables } from '../lib/homeRealtime';
import { inviteUrl, makeMagicInvite, readMagicInvites, saveMagicInvite } from '../lib/magicInvite';
import {
  emailBlockedNotice,
  emailOpenedNotice,
  emailSentNotice,
  inviteContactLabel,
  whatsappInviteNotice,
  whatsappOpenedNotice,
} from '../lib/inviteSms';
import { resolveInviteSender } from '../lib/inviteSender';
import { beginInviteHandoff, cancelInviteHandoff, finishInviteHandoff, inviteChannelHref, type InviteHandoff } from '../lib/openInviteChannel';
import { TRADES, tradeLabel } from '../lib/providers';
import { INVITE_NEEDS_PHONE_COPY } from '../lib/signupPhone';
import { useSenderPhone } from '../lib/useSenderPhone';
import { signupContactsProblem } from '../lib/signupContacts';
import { useStore } from '../lib/store';
import type { TradeId } from '../lib/types';

type InviteKind = 'owner' | 'co_owner' | 'provider';

function ownedHomes(homes: AccountHome[]): AccountHome[] {
  return homes.filter((home) => home.role === 'customer' || home.role === 'co_owner');
}

export function InvitePersonPage() {
  const { demo, name: homeName } = useHousehold();
  const { state } = useStore();
  const navigate = useNavigate();
  const toast = useToast();
  const providerSide = state.persona === 'provider';
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [kind, setKind] = useState<InviteKind>('owner');
  const [homeId, setHomeId] = useState('');
  const [trade, setTrade] = useState<TradeId>('cleaner');
  const [email, setEmail] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<InviteChannel>('whatsapp');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ url: string; contact: string; delivery: InviteChannel; name: string; text: string } | null>(null);
  const [shareOpened, setShareOpened] = useState(false);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<Array<{ id: string; name: string; contact: string; delivery?: string; role: string; kind: string }>>([]);
  const [senderPhone, setSenderPhone] = useSenderPhone();
  const canCoOwn = !providerSide && (demo || ownedHomes(homes).length > 0);
  const ownerHomes = useMemo(() => ownedHomes(homes), [homes]);

  useEffect(() => {
    if (demo) {
      setPending(readMagicInvites().filter((invite) => !invite.acceptedAt && (invite.inviteKind === 'owner' || (invite.inviteKind === 'provider' && !invite.homeId))).map((invite) => ({
        id: invite.token,
        name: invite.helperName,
        contact: invite.contact,
        role: invite.role,
        kind: invite.inviteKind ?? 'provider',
      })));
      return;
    }
    void listAccountHomes({ fresh: true }).then((rows) => {
      setHomes(rows);
      const owned = ownedHomes(rows);
      setHomeId((current) => current || owned[0]?.id || '');
    }).catch(() => setHomes([]));
    const refreshPending = () => {
      void listLiveSentInvites().then(setPending).catch(() => setPending([]));
    };
    refreshPending();
    let stopWatch = () => {};
    void sessionUserId().then((userId) => {
      if (!userId) return;
      stopWatch = watchHomeTables(`sent-invites-${userId}`, [{ table: 'magic_invites', filter: `created_by=eq.${userId}` }], refreshPending).unsubscribe;
    }).catch(() => undefined);
    return () => {
      stopWatch();
    };
  }, [demo]);

  useEffect(() => {
    if (!canCoOwn && kind === 'co_owner') setKind('owner');
  }, [canCoOwn, kind]);

  const submit = async (handoff: InviteHandoff) => {
    setBusy(true);
    setError('');
    try {
      if (kind === 'provider' && !providerSide) {
        cancelInviteHandoff(handoff);
        navigate('/providers/new');
        return;
      }
      const inviteEmail = email.trim();
      const invitePhoneValue = invitePhone.trim();
      const delivery = channel === 'qr' || channel === 'link' ? '' : (channel === 'email' ? inviteEmail : invitePhoneValue || contact.trim());
      let url = '';
      let emailed = false;
      let emailError = '';
      const inviteName = kind === 'owner' ? 'Owner' : kind === 'co_owner' ? (name.trim() || 'Owner') : tradeLabel(trade);
      if (demo) {
        const invite = saveMagicInvite(makeMagicInvite({
          homeName: kind === 'co_owner' ? (homeName || 'Home') : 'Homebook',
          address: '',
          helperName: inviteName,
          role: kind === 'owner' ? 'owner' : kind === 'co_owner' ? 'co_owner' : tradeLabel(trade),
          language: 'en',
          contact: delivery,
          inviteKind: kind,
          delivery: channel === 'link' ? 'link' : channel === 'qr' ? 'qr' : channel === 'email' ? 'email' : 'whatsapp',
          inviteeEmail: inviteEmail || undefined,
          inviteePhone: invitePhoneValue || undefined,
        }));
        url = inviteUrl(invite.token);
        setPending(readMagicInvites().filter((row) => !row.acceptedAt && (row.inviteKind === 'owner' || (row.inviteKind === 'provider' && !row.homeId))).map((row) => ({
          id: row.token,
          name: row.helperName,
          contact: row.contact,
          role: row.role,
          kind: row.inviteKind ?? 'provider',
        })));
      } else if (kind === 'owner') {
        const problem = signupContactsProblem({ email: inviteEmail, phone: invitePhoneValue });
        if (problem) throw new Error(problem);
        const created = await createLiveAccountInvite({
          kind: 'owner',
          email: inviteEmail,
          phone: invitePhoneValue,
          contact: delivery,
          channel,
        });
        url = created.url;
        emailed = created.emailed;
        emailError = created.emailError;
      } else if (kind === 'co_owner') {
        if (!homeId) throw new Error('Choose the home this Co-Owner will join.');
        const created = await inviteLiveCoOwner({
          name: inviteName,
          contact: delivery,
          homeName: ownerHomes.find((home) => home.id === homeId)?.name || homeName,
          homeId,
          channel,
        });
        url = created.url;
        emailed = created.emailed;
        emailError = created.emailError;
      } else {
        const created = await createLiveAccountInvite({
          kind: 'provider',
          email: inviteEmail,
          phone: invitePhoneValue || contact.trim(),
          role: trade,
          helperName: name.trim() || tradeLabel(trade),
          contact: delivery,
          channel,
        });
        url = created.url;
        emailed = created.emailed;
        emailError = created.emailError;
      }
      const sender = await resolveInviteSender({ demo });
      if (channel === 'qr' || channel === 'link') {
        setShare({ url, contact: delivery, delivery: channel, name: inviteName, text: url });
        setNotice(channel === 'link' ? `Share link ready for ${inviteName}.` : `QR invite ready for ${inviteName}.`);
        setShareOpened(true);
      } else if (channel === 'email' && emailed) {
        cancelInviteHandoff(handoff);
        setShare({ url, contact: delivery, delivery: channel, name: inviteName, text: url });
        setNotice(emailSentNotice(delivery));
        setShareOpened(true);
      } else {
        const opened = await finishInviteHandoff(handoff, inviteChannelHref({
          channel,
          contact: delivery,
          subject: 'Homebook invite',
          text: url,
          url,
        }));
        setShare({ url, contact: delivery, delivery: channel, name: inviteName, text: url });
        setNotice(channel === 'whatsapp'
          ? (opened === 'opened' ? whatsappOpenedNotice(delivery) : whatsappInviteNotice(delivery))
          : (opened === 'opened' ? emailOpenedNotice(delivery) : emailBlockedNotice(delivery, emailError)));
        setShareOpened(opened === 'opened');
      }
      if (!demo) setPending(await listLiveSentInvites().catch(() => pending));
      void sender;
    } catch (caught) {
      cancelInviteHandoff(handoff);
      setError(caught instanceof Error ? caught.message : 'The invite could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg" data-testid="invite-person-page">
      <PageHeader
        kicker="Invite"
        title="Invite someone"
        lede={providerSide
          ? 'Invite an Owner to start their own home, or a Provider of any type.'
          : 'Invite an Owner to start their own home, a Co-Owner to join a home you own, or a Provider of any type.'}
        back={{ to: providerSide ? '/sp' : '/people', label: providerSide ? 'Today' : 'People' }}
      />
      <div className="hb-seg" data-testid="invite-kind-tabs" style={{ gridTemplateColumns: canCoOwn ? '1fr 1fr 1fr' : '1fr 1fr' }}>
        <button type="button" className={`hb-seg-item${kind === 'owner' ? ' on' : ''}`} onClick={() => setKind('owner')}>Owner</button>
        {canCoOwn ? (
          <button type="button" className={`hb-seg-item${kind === 'co_owner' ? ' on' : ''}`} data-testid="invite-kind-co-owner" onClick={() => setKind('co_owner')}>Co-Owner</button>
        ) : null}
        <button type="button" className={`hb-seg-item${kind === 'provider' ? ' on' : ''}`} onClick={() => setKind('provider')}>Provider</button>
      </div>
      {kind === 'owner' ? (
        <p className="muted">They enter their own address and create their own home. They are not added to your home.</p>
      ) : null}
      {kind === 'co_owner' ? (
        <p className="muted">They join the home you choose. The address and home details are already filled in.</p>
      ) : null}
      {kind === 'provider' && !providerSide ? (
        <p className="muted">Add this provider to your home, including their rate, from Add Provider.</p>
      ) : null}
      {kind === 'provider' && providerSide ? (
        <p className="muted">They join Homebook as that provider type. A homeowner can add them later.</p>
      ) : null}
      {!providerSide ? <Link className="btn btn-ghost" to="/vendor-pass">1-Time Pass</Link> : null}
      {!demo && channel !== 'qr' && channel !== 'link' && !savedCustomerPhone(senderPhone) ? (
        <SenderPhoneGate
          onSaved={(saved) => {
            setSenderPhone(saved);
            setError('');
          }}
        />
      ) : null}
      {kind === 'provider' && !providerSide ? (
        <Link className="btn" to="/providers/new">Add Provider</Link>
      ) : (
        <form
          className="card stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (kind === 'owner') {
              const problem = signupContactsProblem({ email, phone: invitePhone });
              if (problem) {
                setError(problem);
                return;
              }
            }
            if (kind === 'co_owner' && channel !== 'qr' && channel !== 'link' && name.trim().length < 2) {
              setError('Add their name.');
              return;
            }
            if (kind === 'provider' && providerSide && !email.trim() && !invitePhone.trim() && channel !== 'qr') {
              setError('Add a phone number or email.');
              return;
            }
            if (channel !== 'qr' && channel !== 'link' && !demo && !savedCustomerPhone(senderPhone)) {
              setError(INVITE_NEEDS_PHONE_COPY);
              return;
            }
            const handoff = beginInviteHandoff(channel);
            void submit(handoff);
          }}
        >
          {kind === 'co_owner' && ownerHomes.length > 1 ? (
            <label className="field">
              <span className="field-label">Home</span>
              <select value={homeId} onChange={(event) => setHomeId(event.target.value)} aria-label="Home">
                {ownerHomes.map((home) => (
                  <option key={home.id} value={home.id}>{[home.name, home.address].filter(Boolean).join(' · ')}</option>
                ))}
              </select>
            </label>
          ) : null}
          {kind === 'co_owner' ? (
            <label className="field">
              <span className="field-label">Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          ) : null}
          {kind === 'provider' && providerSide ? (
            <>
              <label className="field">
                <span className="field-label">Provider type</span>
                <select value={trade} onChange={(event) => setTrade(event.target.value as TradeId)} aria-label="Provider type">
                  {TRADES.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">Name</span>
                <input value={name} onChange={(event) => setName(event.target.value)} />
              </label>
            </>
          ) : null}
          {kind === 'owner' || (kind === 'provider' && providerSide) ? (
            <>
              <label className="field">
                <span className="field-label">Email address</span>
                <input value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Email address" inputMode="email" />
              </label>
              <label className="field">
                <span className="field-label">Phone number</span>
                <input value={invitePhone} onChange={(event) => setInvitePhone(event.target.value)} aria-label="Phone number" inputMode="tel" />
              </label>
              <div className="channel-toggle" role="radiogroup" aria-label="Invite channel">
                <button type="button" role="radio" aria-checked={channel === 'whatsapp'} className={`chip-button${channel === 'whatsapp' ? ' chip-on' : ''}`} data-testid="invite-channel-whatsapp" onClick={() => setChannel('whatsapp')}>WhatsApp</button>
                <button type="button" role="radio" aria-checked={channel === 'qr'} className={`chip-button${channel === 'qr' ? ' chip-on' : ''}`} data-testid="invite-channel-qr" onClick={() => setChannel('qr')}>QR Code</button>
                <button type="button" role="radio" aria-checked={channel === 'email'} className={`chip-button${channel === 'email' ? ' chip-on' : ''}`} data-testid="invite-channel-email" onClick={() => setChannel('email')}>Email</button>
              </div>
              {channel === 'whatsapp' || invitePhone.trim() ? <SmsConsent purpose="invite" /> : null}
            </>
          ) : (
            <InviteContactField
              channel={channel}
              value={contact}
              includeQr
              includeLink={kind === 'co_owner'}
              onChannel={(next) => {
                setChannel(next);
                setContact('');
                setError('');
              }}
              onValue={setContact}
            />
          )}
          {error ? <p className="notice">{error}</p> : null}
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : kind === 'owner' ? 'Invite Owner' : kind === 'co_owner' ? 'Invite Co-Owner' : 'Invite Provider'}</button>
        </form>
      )}
      {share ? (
        <div className="stack" data-testid="invite-person-share">
          {share.delivery === 'qr' || share.delivery === 'link' ? <InviteQrReady url={share.url} name={share.name} kind={share.delivery === 'link' ? 'link' : 'qr'} /> : null}
          {share.contact && !share.contact.includes('@') && share.delivery !== 'qr' && share.delivery !== 'link' ? (
            <InviteSmsNotice phone={share.contact} opened={shareOpened} />
          ) : notice ? <p className="notice">{notice}</p> : null}
          {share.delivery === 'qr' || share.delivery === 'link' ? null : (
            <>
              <p className="muted invite-url-text">{share.url}</p>
              <ShareActions contact={share.contact} subject="Homebook invite" text={share.text} url={share.url} onWhatsApp={() => setShareOpened(true)} onEmail={() => setShareOpened(true)} />
            </>
          )}
        </div>
      ) : null}
      <section className="card stack" data-testid="sent-invite-list">
        <h2 style={{ margin: 0 }}>Pending invites</h2>
        {pending.length === 0 ? <p className="muted" style={{ margin: 0 }}>No pending invites.</p> : null}
        {pending.map((row) => (
          <div key={row.id} className="split">
            <div>
              <strong>{row.kind === 'owner' ? 'Owner' : row.kind === 'co_owner' ? 'Co-Owner' : row.role || row.name}</strong>
              <div className="muted">{inviteContactLabel(row.contact, row.delivery)}</div>
            </div>
            {!demo ? (
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => {
                  void revokeLiveAccountInvite(row.id)
                    .then(() => listLiveSentInvites())
                    .then(setPending)
                    .catch((caught: unknown) => toast(caught instanceof Error ? caught.message : 'The invite could not be cancelled.'));
                }}
              >
                Cancel
              </button>
            ) : null}
          </div>
        ))}
      </section>
    </div>
  );
}
