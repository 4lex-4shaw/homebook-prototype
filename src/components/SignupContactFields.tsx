import { SmsConsent } from './SmsConsent';

export function SignupContactFields({
  email,
  phone,
  onEmail,
  onPhone,
  emailTestId = 'signup-email',
  phoneTestId = 'signup-phone',
}: {
  email: string;
  phone: string;
  onEmail: (value: string) => void;
  onPhone: (value: string) => void;
  emailTestId?: string;
  phoneTestId?: string;
}) {
  return (
    <>
      <label className="field">
        <span className="field-label">Email (required)</span>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          placeholder="you@email.com"
          data-testid={emailTestId}
          required
          onChange={(event) => onEmail(event.target.value)}
        />
      </label>
      <label className="field">
        <span className="field-label">Phone (required)</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={phone}
          maxLength={40}
          placeholder="917-555-0100"
          data-testid={phoneTestId}
          required
          onChange={(event) => onPhone(event.target.value)}
        />
      </label>
      <SmsConsent />
    </>
  );
}
