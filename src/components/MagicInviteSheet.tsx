import { useState } from 'react';
import { FormActions, onFormKeyDown } from './FormActions';
import { InviteContactField } from './InviteContactField';
import { InviteSmsNotice } from './InviteSmsNotice';
import { SmsConsent } from './SmsConsent';
import { SenderPhoneGate } from './SenderPhoneGate';
import { InviteQrReady } from './InviteQrReady';
import { ShareActions } from './ShareActions';
import { Modal } from './ui';
import { HELPER_LANGUAGES } from '../lib/languages';
import { useHousehold } from '../lib/householdContext';
import { savedCustomerPhone } from '../lib/customerPhone';
import { providerEmailPendingNotice, readdHomeProvider, readdWaitingOnEmail } from '../lib/providerIdentityRemote';
import { createLiveMagicInvite } from '../lib/inviteRemote';
import { qrInviteContact, type InviteChannel } from '../lib/inviteContact';
import {
  emailBlockedNotice,
  emailOpenedNotice,
  emailSentNotice,
  whatsappInviteNotice,
  whatsappOpenedNotice,
} from '../lib/inviteSms';
import { helperInviteShareText, resolveInviteSender } from '../lib/inviteSender';
import { inviteProblem, inviteUrl, makeMagicInvite, randomToken, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { beginInviteHandoff, cancelInviteHandoff, finishInviteHandoff, inviteChannelHref, type InviteHandoff } from '../lib/openInviteChannel';
import { parseProviderRate, phoneDigits, requiredProviderAddProblem, requiredProviderContactProblem, requiredProviderPhoneProblem } from '../lib/providers';
import { INVITE_NEEDS_PHONE_COPY } from '../lib/signupPhone';
import { useSenderPhone } from '../lib/useSenderPhone';
import { useStore } from '../lib/store';
import { TRADES, type Provider, type TradeId } from '../lib/types';

export function MagicInviteSheet({
  homeName,
  address,
  onClose,
  onSent,
}: {
  homeName: string;
  address: string;
  onClose: () => void;
  onSent: (invite: MagicInvite, notice: string) => void;
}) {
  const { demo } = useHousehold();
  const { state, saveProvider, markInvited } = useStore();
  const [senderPhone, setSenderPhone] = useSenderPhone();
  const [shareOpened, setShareOpened] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<TradeId>('cleaner');
  const [language, setLanguage] = useState('en');
  const [channel, setChannel] = useState<InviteChannel>('whatsapp');
  const [contact, setContact] = useState('');
  const [providerPhone, setProviderPhone] = useState('');
  const [providerEmail, setProviderEmail] = useState('');
  const [rateText, setRateText] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<MagicInvite | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sender, setSender] = useState('I');

  const ensureProviderEntry = (): { ok: true; provider: Provider } | { ok: false; reason: string } => {
    const trimmedContact = channel === 'qr' ? '' : contact.trim();
    const isEmail = channel === 'email' || trimmedContact.includes('@');
    const email = isEmail ? trimmedContact : providerEmail.trim();
    const phoneNumber = channel === 'whatsapp' ? trimmedContact : providerPhone.trim();
    const digits = phoneDigits(phoneNumber);
    const existing = state.providers.find((row) => {
      if (row.removedAt || row.leftAt || row.directoryHidden || row.active === false) return false;
      if (email && (row.email ?? '').trim().toLowerCase() === email.toLowerCase()) return true;
      if (digits && phoneDigits(row.phone) === digits) return true;
      return false;
    });
    const saved = saveProvider({
      id: existing?.id,
      name: name.trim(),
      company: existing?.company ?? '',
      trade: role,
      phone: phoneNumber || existing?.phone || '',
      email: email || existing?.email || '',
      website: existing?.website ?? '',
      serviceArea: existing?.serviceArea ?? '',
      preferredContact: isEmail ? 'email' : 'text',
      notes: existing?.notes ?? '',
      language,
      rate: parseProviderRate(rateText) || existing?.rate,
    });
    if (!saved.ok) return saved;
    markInvited(saved.id);
    return { ok: true, provider: saved.provider };
  };

  const send = async (handoff: InviteHandoff) => {
    const ensured = ensureProviderEntry();
    if (!ensured.ok) {
      cancelInviteHandoff(handoff);
      setError(ensured.reason);
      return;
    }
    setBusy(true);
    setError('');
    const roleLabel = TRADES.find((trade) => trade.id === role)?.label ?? role;
    try {
      let next: MagicInvite;
      let emailed = false;
      let emailError = '';
      let readdedStatus = '';
      if (demo) {
        next = saveMagicInvite(makeMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact: channel === 'qr' ? (contact.trim() || ensured.provider.phone || ensured.provider.email || qrInviteContact()) : contact,
          spId: ensured.provider.id,
          token: `demo-${randomToken()}`,
        }));
      } else {
        const readded = await readdHomeProvider(ensured.provider);
        readdedStatus = readded.status;
        const live = await createLiveMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact: channel === 'qr' ? (contact.trim() || qrInviteContact()) : contact,
          spId: readded.spId,
          channel,
        });
        next = live.invite;
        emailed = live.emailed;
        emailError = live.emailError;
      }
      const senderName = await resolveInviteSender({ demo });
      const url = inviteUrl(next.token);
      const shareText = helperInviteShareText(senderName);
      const inviteContact = next.contact.trim();
      let line: string;
      let opened = false;
      if (channel === 'qr') {
        line = `QR invite ready for ${name.trim()}. They can scan the code to open it.`;
        opened = true;
      } else if (channel === 'email' && emailed) {
        cancelInviteHandoff(handoff);
        line = emailSentNotice(inviteContact);
        opened = true;
      } else {
        const result = await finishInviteHandoff(handoff, inviteChannelHref({
          channel,
          contact: inviteContact,
          subject: 'Homebook invite',
          text: shareText,
          url,
        }));
        opened = result === 'opened';
        if (channel === 'whatsapp') {
          line = opened ? whatsappOpenedNotice(inviteContact) : whatsappInviteNotice(inviteContact);
        } else if (opened) {
          line = emailOpenedNotice(inviteContact);
        } else {
          line = emailBlockedNotice(inviteContact, emailError);
        }
      }
      setInvite(next);
      setSender(senderName);
      const shown = !demo && readdWaitingOnEmail(readdedStatus) ? providerEmailPendingNotice(name) : line;
      setNotice(shown);
      setShareOpened(opened);
      onSent(next, shown);
    } catch (caught) {
      cancelInviteHandoff(handoff);
      setError(caught instanceof Error ? caught.message : 'The invite could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Invite a helper" onClose={onClose}>
      <div data-testid="magic-invite-sheet">
        <h2>Invite a helper</h2>
        <p className="muted">They open one link, enter a code, and see the home packet. No password.</p>
        {!invite && channel !== 'qr' && !demo && !savedCustomerPhone(senderPhone) ? (
          <SenderPhoneGate
            onSaved={(saved) => {
              setSenderPhone(saved);
              setError('');
            }}
          />
        ) : !invite ? (
          <form
            className="stack"
            noValidate
            onKeyDown={onFormKeyDown}
            onSubmit={(event) => {
              event.preventDefault();
              const problem = inviteProblem({ name, role, language, contact, channel });
              if (problem) {
                setError(problem);
                setPhoneError('');
                return;
              }
              const phoneIssue = channel === 'whatsapp'
                ? requiredProviderPhoneProblem(contact)
                : channel === 'email'
                  ? (providerPhone.trim() ? requiredProviderPhoneProblem(providerPhone) : null)
                  : requiredProviderContactProblem(providerPhone, providerEmail);
              if (phoneIssue) {
                setPhoneError(phoneIssue);
                setError('');
                return;
              }
              const addIssue = requiredProviderAddProblem({
                phone: channel === 'whatsapp' ? contact : providerPhone,
                email: channel === 'email' ? contact : providerEmail,
                trade: role,
                trades: [role],
                rate: rateText,
              });
              if (addIssue) {
                setPhoneError(addIssue);
                setError('');
                return;
              }
              setPhoneError('');
              if (channel !== 'qr' && !demo && !savedCustomerPhone(senderPhone)) {
                setError(INVITE_NEEDS_PHONE_COPY);
                return;
              }
              const handoff = beginInviteHandoff(channel);
              void send(handoff);
            }}
          >
            <label className="field">
              <span className="field-label">Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required />
            </label>
            <label className="field">
              <span className="field-label">Role</span>
              <select value={role} onChange={(event) => setRole(event.target.value as TradeId)}>
                {TRADES.map((trade) => (
                  <option key={trade.id} value={trade.id}>{trade.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Language</span>
              <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                {HELPER_LANGUAGES.map((row) => (
                  <option key={row.id} value={row.id}>{row.label}</option>
                ))}
              </select>
            </label>
            <InviteContactField
              channel={channel}
              value={contact}
              includeQr
              qrHint="They scan the code with their phone camera. Add a phone number or an email to add them."
              onChannel={(next) => {
                setChannel(next);
                setContact('');
                setError('');
                setPhoneError('');
              }}
              onValue={(value) => {
                setContact(value);
                if (channel === 'whatsapp') setPhoneError('');
              }}
            />
            {channel !== 'whatsapp' ? (
              <>
                <label className="field">
                  <span className="field-label">Phone number</span>
                  <input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder="(555) 123-4567"
                    value={providerPhone}
                    aria-invalid={phoneError ? true : undefined}
                    aria-describedby={phoneError ? 'invite-provider-phone-error' : undefined}
                    data-testid="invite-provider-phone"
                    onChange={(event) => {
                      setProviderPhone(event.target.value);
                      setPhoneError('');
                      setError('');
                    }}
                  />
                </label>
                {channel === 'qr' ? (
                  <label className="field">
                    <span className="field-label">Email</span>
                    <input
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="name@example.com"
                      value={providerEmail}
                      data-testid="invite-provider-email"
                      onChange={(event) => {
                        setProviderEmail(event.target.value);
                        setPhoneError('');
                        setError('');
                      }}
                    />
                  </label>
                ) : null}
                {phoneError ? <p className="notice notice-bad" id="invite-provider-phone-error">{phoneError}</p> : null}
              </>
            ) : phoneError ? <p className="notice notice-bad" id="invite-provider-phone-error">{phoneError}</p> : null}
            <label className="field">
              <span className="field-label">Hourly Rate</span>
              <input
                value={rateText}
                onChange={(event) => setRateText(event.target.value)}
                placeholder="45.00"
                aria-label="Hourly Rate"
                inputMode="decimal"
                data-testid="invite-provider-rate"
              />
            </label>
            {channel !== 'whatsapp' && providerPhone.trim() ? <SmsConsent purpose="invite" /> : null}
            {error ? <p className="notice">{error}</p> : null}
            <FormActions label={busy ? 'Sending…' : 'Send invite'} disabled={busy} />
          </form>
        ) : (
          <div className="stack" data-testid={channel === 'qr' ? 'invite-qr-ready-sheet' : channel === 'email' ? 'invite-email-ready' : 'invite-whatsapp-ready'}>
            {channel === 'qr' ? (
              <InviteQrReady url={inviteUrl(invite.token)} name={invite.helperName} />
            ) : channel === 'whatsapp' ? (
              <InviteSmsNotice phone={invite.contact} opened={shareOpened} />
            ) : notice ? <p className="notice" data-testid="invite-share-notice">{notice}</p> : null}
            {demo ? <p className="muted">Demo invite stays on this phone. Sign in to send a live link that opens on another device.</p> : null}
            {channel === 'qr' ? null : (
              <>
                <p className="muted invite-url-text" data-testid="invite-url-text">{inviteUrl(invite.token)}</p>
                <ShareActions
                  contact={invite.contact}
                  subject="Homebook invite"
                  text={helperInviteShareText(sender)}
                  url={inviteUrl(invite.token)}
                  onWhatsApp={() => setShareOpened(true)}
                  onEmail={() => setShareOpened(true)}
                />
              </>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
