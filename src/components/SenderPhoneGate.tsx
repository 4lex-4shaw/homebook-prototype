import { useState } from 'react';
import { FormActions, onFormKeyDown } from './FormActions';
import { persistAccountPhone, signupPhoneProblem } from '../lib/signupPhone';
import { INVITE_NEEDS_PHONE_COPY } from '../lib/signupPhone';
import { OwnPhoneVerify } from './OwnPhoneVerify';

export function SenderPhoneGate({
  onSaved,
}: {
  onSaved: (phone: string) => void;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="stack"
      data-testid="sender-phone-gate"
      onKeyDown={onFormKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        const problem = signupPhoneProblem(value);
        if (problem) {
          setError(problem);
          return;
        }
        setBusy(true);
        setError('');
        void persistAccountPhone(value)
          .then((phone) => onSaved(phone))
          .catch((caught: unknown) => {
            setError(caught instanceof Error ? caught.message : 'The phone number could not be saved.');
          })
          .finally(() => setBusy(false));
      }}
    >
      <p className="notice">{INVITE_NEEDS_PHONE_COPY}</p>
      <label className="field">
        <span className="field-label">Your phone</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value}
          maxLength={40}
          placeholder="917-555-0100"
          data-testid="sender-phone"
          onChange={(event) => {
            setValue(event.target.value);
            setError('');
          }}
        />
      </label>
      {error ? <p className="notice">{error}</p> : null}
      <FormActions label={busy ? 'Saving…' : 'Save phone'} disabled={busy} />
      <OwnPhoneVerify defaultPhone={value} testId="sender-own-phone" onContactSaved={onSaved} onVerified={onSaved} />
    </form>
  );
}
