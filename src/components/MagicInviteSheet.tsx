import { useState } from 'react';
import { FormActions, onFormKeyDown } from './FormActions';
import { InviteContactField } from './InviteContactField';
import { InviteSmsNotice } from './InviteSmsNotice';
import { SenderPhoneGate } from './SenderPhoneGate';
import { ShareActions } from './ShareActions';
import { Modal } from './ui';
import { HELPER_LANGUAGES } from '../lib/languages';
import { useHousehold } from '../lib/householdContext';
import { savedCustomerPhone } from '../lib/customerPhone';
import { ensureProviderOnServer } from '../lib/homeMessages';
import { createLiveMagicInvite } from '../lib/inviteRemote';
import type { InviteChannel } from '../lib/inviteContact';
import { whatsappInviteNotice } from '../lib/inviteSms';
import { resolveInviteSender } from '../lib/inviteSender';
import { inviteProblem, inviteShareText, inviteUrl, makeMagicInvite, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { phoneDigits } from '../lib/providers';
import { INVITE_NEEDS_PHONE_COPY, knownAccountPhone } from '../lib/signupPhone';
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
  const { demo, phone, savePhone } = useHousehold();
  const { state, saveProvider, markInvited } = useStore();
  const [senderPhone, setSenderPhone] = useState(() => knownAccountPhone({ homePhone: phone }));
  const [whatsappOpened, setWhatsappOpened] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<TradeId>('cleaner');
  const [language, setLanguage] = useState('en');
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<MagicInvite | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sender, setSender] = useState('I');

  const ensureProviderEntry = (): { ok: true; provider: Provider } | { ok: false; reason: string } => {
    const trimmedContact = contact.trim();
    const isEmail = channel === 'email' || trimmedContact.includes('@');
    const email = isEmail ? trimmedContact : '';
    const phone = isEmail ? '' : trimmedContact;
    const digits = phoneDigits(phone);
    const existing = state.providers.find((row) => {
      if (row.removedAt) return false;
      if (email && (row.email ?? '').trim().toLowerCase() === email.toLowerCase()) return true;
      if (digits && phoneDigits(row.phone) === digits) return true;
      return false;
    });
    const saved = saveProvider({
      id: existing?.id,
      name: name.trim(),
      company: existing?.company ?? '',
      trade: role,
      phone: phone || existing?.phone || '',
      email: email || existing?.email || '',
      website: existing?.website ?? '',
      serviceArea: existing?.serviceArea ?? '',
      preferredContact: isEmail ? 'email' : 'text',
      notes: existing?.notes ?? '',
      language,
    });
    if (!saved.ok) return saved;
    markInvited(saved.id);
    return { ok: true, provider: saved.provider };
  };

  const send = async () => {
    const problem = inviteProblem({ name, role, language, contact, channel });
    if (problem) {
      setError(problem);
      return;
    }
    if (!demo && !savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone)) {
      setError(INVITE_NEEDS_PHONE_COPY);
      return;
    }
    const ensured = ensureProviderEntry();
    if (!ensured.ok) {
      setError(ensured.reason);
      return;
    }
    setBusy(true);
    setError('');
    const roleLabel = TRADES.find((trade) => trade.id === role)?.label ?? role;
    try {
      let next: MagicInvite;
      let line: string;
      if (demo) {
        next = saveMagicInvite(makeMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact,
          spId: ensured.provider.id,
        }));
        line = 'Demo invite stays on this phone. Sign in to send a live link that opens on another device.';
      } else {
        await ensureProviderOnServer(ensured.provider);
        const live = await createLiveMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact,
          spId: ensured.provider.id,
        });
        next = live.invite;
        if (channel === 'email') {
          line = live.emailed
            ? `Email sent to ${contact.trim()}`
            : live.emailError
              ? `Invite saved. Email did not send: ${live.emailError}`
              : 'Invite saved. Copy the link or open Mail to send it.';
        } else {
          line = whatsappInviteNotice(contact.trim());
        }
      }
      const senderName = await resolveInviteSender({ demo });
      setInvite(next);
      setSender(senderName);
      setNotice(line);
      setWhatsappOpened(false);
      onSent(next, line);
    } catch (caught) {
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
        {!invite && !demo && !savedCustomerPhone(senderPhone) && !savedCustomerPhone(phone) ? (
          <SenderPhoneGate
            onSaved={(saved) => {
              savePhone(saved);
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
              void send();
            }}
          >
            <label className="field">
              <span className="field-label">Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" />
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
              onChannel={(next) => {
                setChannel(next);
                setContact('');
                setError('');
              }}
              onValue={setContact}
            />
            {error ? <p className="notice">{error}</p> : null}
            <FormActions label={busy ? 'Sending…' : 'Send invite'} disabled={busy} />
          </form>
        ) : (
          <div className="stack" data-testid={channel === 'email' ? 'invite-email-ready' : 'invite-whatsapp-ready'}>
            {channel === 'whatsapp' && !demo ? (
              <InviteSmsNotice phone={invite.contact} opened={whatsappOpened} />
            ) : notice ? <p className="notice">{notice}</p> : null}
            <p className="muted invite-url-text" data-testid="invite-url-text">{inviteUrl(invite.token)}</p>
            <ShareActions
              contact={invite.contact}
              subject="Homebook invite"
              text={inviteShareText(sender)}
              url={inviteUrl(invite.token)}
              onWhatsApp={() => setWhatsappOpened(true)}
            />
            <button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
