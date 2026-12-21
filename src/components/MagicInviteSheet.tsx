import { useState } from 'react';
import { FormActions, onFormKeyDown } from './FormActions';
import { InviteContactField } from './InviteContactField';
import { InviteSmsNotice } from './InviteSmsNotice';
import { ShareActions } from './ShareActions';
import { Modal } from './ui';
import { HELPER_LANGUAGES } from '../lib/languages';
import { useHousehold } from '../lib/householdContext';
import { createLiveMagicInvite } from '../lib/inviteRemote';
import type { InviteChannel } from '../lib/inviteContact';
import { smsInviteNotice } from '../lib/inviteSms';
import { inviteProblem, inviteShareText, inviteUrl, makeMagicInvite, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { TRADES } from '../lib/types';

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
  const [name, setName] = useState('');
  const [role, setRole] = useState('cleaner');
  const [language, setLanguage] = useState('en');
  const [channel, setChannel] = useState<InviteChannel>('email');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<MagicInvite | null>(null);
  const [notice, setNotice] = useState('');
  const [texted, setTexted] = useState(false);
  const [smsError, setSmsError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const problem = inviteProblem({ name, role, language, contact, channel });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    const roleLabel = TRADES.find((trade) => trade.id === role)?.label ?? role;
    try {
      let next: MagicInvite;
      let line: string;
      let sentText = false;
      let sendError = '';
      if (demo) {
        next = saveMagicInvite(makeMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact,
        }));
        line = 'Demo invite stays on this phone. Sign in to send a live link that opens on another device.';
      } else {
        const live = await createLiveMagicInvite({
          homeName,
          address,
          helperName: name,
          role: roleLabel,
          language,
          contact,
        });
        next = live.invite;
        if (channel === 'email') {
          line = live.emailed
            ? `Email sent to ${contact.trim()}`
            : live.emailError
              ? `Invite saved. Email did not send: ${live.emailError}`
              : 'Invite saved. Copy the link or open Mail to send it.';
        } else {
          sentText = live.texted;
          sendError = live.smsError;
          line = smsInviteNotice({ texted: live.texted, smsError: live.smsError, phone: contact.trim() });
        }
      }
      setInvite(next);
      setNotice(line);
      setTexted(sentText);
      setSmsError(sendError);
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
        {!invite ? (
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
              <select value={role} onChange={(event) => setRole(event.target.value)}>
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
          <div className="stack" data-testid={channel === 'email' ? 'invite-email-ready' : 'invite-sms-ready'}>
            {channel === 'sms' && !demo ? (
              <InviteSmsNotice texted={texted} smsError={smsError} phone={invite.contact} />
            ) : notice ? <p className="notice">{notice}</p> : null}
            <p className="muted invite-url-text" data-testid="invite-url-text">{inviteUrl(invite.token)}</p>
            <ShareActions
              contact={invite.contact}
              subject="Homebook invite"
              text={inviteShareText(invite)}
              url={inviteUrl(invite.token)}
            />
            <button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
