import type { InviteChannel } from '../lib/inviteContact';

export function InviteContactField({
  channel,
  value,
  onChannel,
  onValue,
  optional = false,
  includeQr = false,
  qrHint = 'They scan the code with their phone camera. No phone number or email is needed.',
}: {
  channel: InviteChannel;
  value: string;
  onChannel: (channel: InviteChannel) => void;
  onValue: (value: string) => void;
  optional?: boolean;
  includeQr?: boolean;
  qrHint?: string;
}) {
  const email = channel === 'email';
  const qr = channel === 'qr';
  return (
    <div className="stack" data-testid="invite-contact-field">
      <div className="channel-toggle" role="radiogroup" aria-label="Invite channel">
        <button
          type="button"
          role="radio"
          aria-checked={channel === 'whatsapp'}
          className={`chip-button${channel === 'whatsapp' ? ' chip-on' : ''}`}
          data-testid="invite-channel-whatsapp"
          onClick={() => onChannel('whatsapp')}
        >
          WhatsApp
        </button>
        {includeQr ? (
          <button
            type="button"
            role="radio"
            aria-checked={qr}
            className={`chip-button${qr ? ' chip-on' : ''}`}
            data-testid="invite-channel-qr"
            onClick={() => onChannel('qr')}
          >
            QR Code
          </button>
        ) : null}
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
      {qr ? (
        <p className="muted" data-testid="invite-qr-hint">{qrHint}</p>
      ) : (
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
      )}
    </div>
  );
}
