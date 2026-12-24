import type { InviteChannel } from '../lib/inviteContact';

export function InviteContactField({
  channel,
  value,
  onChannel,
  onValue,
  optional = false,
}: {
  channel: InviteChannel;
  value: string;
  onChannel: (channel: InviteChannel) => void;
  onValue: (value: string) => void;
  optional?: boolean;
}) {
  const email = channel === 'email';
  return (
    <div className="stack" data-testid="invite-contact-field">
      <div className="channel-toggle" role="radiogroup" aria-label="Invite channel">
        <button
          type="button"
          role="radio"
          aria-checked={!email}
          className={`chip-button${!email ? ' chip-on' : ''}`}
          data-testid="invite-channel-whatsapp"
          onClick={() => onChannel('whatsapp')}
        >
          WhatsApp
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={email}
          className={`chip-button${email ? ' chip-on' : ''}`}
          data-testid="invite-channel-email"
          onClick={() => onChannel('email')}
        >
          Email
        </button>
      </div>
      <label className="field">
        <span className="field-label">{email ? 'Email Address' : 'Phone number'}{optional ? ' (optional)' : ''}</span>
        {email ? (
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="name@example.com"
            value={value}
            required={!optional}
            onChange={(event) => onValue(event.target.value)}
          />
        ) : (
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="(555) 123-4567"
            value={value}
            required={!optional}
            onChange={(event) => onValue(event.target.value)}
          />
        )}
      </label>
    </div>
  );
}
