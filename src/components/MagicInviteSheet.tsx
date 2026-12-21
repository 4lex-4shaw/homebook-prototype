import { useState } from 'react';
import { FormActions, onFormKeyDown } from './FormActions';
import { Modal } from './ui';
import { HELPER_LANGUAGES } from '../lib/languages';
import { inviteProblem, inviteShareText, inviteUrl, makeMagicInvite, saveMagicInvite, type MagicInvite } from '../lib/magicInvite';
import { emailHref, shareInvite, smsHref, whatsappHref } from '../lib/shareInvite';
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
  const [name, setName] = useState('');
  const [role, setRole] = useState('cleaner');
  const [language, setLanguage] = useState('en');
  const [contact, setContact] = useState('');
  const [error, setError] = useState('');
  const [invite, setInvite] = useState<MagicInvite | null>(null);
  const [notice, setNotice] = useState('');

  const send = async () => {
    const problem = inviteProblem({ name, role, language, contact });
    if (problem) {
      setError(problem);
      return;
    }
    const next = saveMagicInvite(makeMagicInvite({
      homeName,
      address,
      helperName: name,
      role: TRADES.find((trade) => trade.id === role)?.label ?? role,
      language,
      contact,
    }));
    setInvite(next);
    const url = inviteUrl(next.token);
    const result = await shareInvite({ title: 'Homebook invite', text: inviteShareText(next), url });
    const line = result === 'shared' ? 'Invite ready to send.' : result === 'copied' ? 'Invite link copied.' : 'Share the invite with a tap below.';
    setNotice(line);
    onSent(next, line);
  };

  return (
    <Modal title="Invite a helper" onClose={onClose}>
      <div data-testid="magic-invite-sheet">
        <h2>Invite a helper</h2>
        <p className="muted">They open one link, enter a code, and see the home packet. No password.</p>
        {!invite ? (
          <form
            className="stack"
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
            <label className="field">
              <span className="field-label">Phone or email</span>
              <input value={contact} onChange={(event) => setContact(event.target.value)} autoComplete="email" />
            </label>
            {error ? <p className="notice">{error}</p> : null}
            <FormActions label="Send invite" />
          </form>
        ) : (
          <div className="stack">
            {notice ? <p className="notice">{notice}</p> : null}
            <p className="muted" style={{ margin: 0 }}>{inviteUrl(invite.token)}</p>
            <div className="cluster">
              {invite.contact.includes('@') ? (
                <a className="btn" href={emailHref(invite.contact, 'Homebook invite', `${inviteShareText(invite)}\n${inviteUrl(invite.token)}`)}>Email</a>
              ) : (
                <>
                  <a className="btn" href={smsHref(invite.contact, `${inviteShareText(invite)} ${inviteUrl(invite.token)}`)}>Text</a>
                  <a className="btn btn-soft" href={whatsappHref(invite.contact, `${inviteShareText(invite)} ${inviteUrl(invite.token)}`)}>WhatsApp</a>
                </>
              )}
              <button type="button" className="btn btn-ghost" onClick={onClose}>Done</button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
