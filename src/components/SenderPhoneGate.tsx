import { useState } from 'react';
import { INVITE_NEEDS_PHONE_COPY } from '../lib/signupPhone';
import { OwnPhoneVerify } from './OwnPhoneVerify';

export function SenderPhoneGate({
  onSaved,
}: {
  onSaved: (phone: string) => void;
}) {
  const [readyPhone, setReadyPhone] = useState('');

  return (
    <div className="stack" data-testid="sender-phone-gate">
      <p className="notice">{INVITE_NEEDS_PHONE_COPY}</p>
      <p className="muted" style={{ margin: 0 }}>This is your own phone for the invite message. It is not saved as the home contact number.</p>
      <OwnPhoneVerify
        defaultPhone=""
        label="Your phone"
        testId="sender-phone"
        onContactSaved={(phone) => setReadyPhone(phone)}
        onVerified={(phone) => {
          setReadyPhone(phone);
          onSaved(phone);
        }}
      />
      {readyPhone ? (
        <button
          className="btn"
          type="button"
          data-testid="sender-phone-continue"
          onClick={() => onSaved(readyPhone)}
        >
          Use this number to send the invite
        </button>
      ) : null}
    </div>
  );
}
