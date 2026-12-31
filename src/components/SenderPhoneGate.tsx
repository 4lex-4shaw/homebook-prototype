import { useEffect, useState } from 'react';
import { sessionAuthPhone } from '../lib/account';
import { INVITE_NEEDS_PHONE_COPY, sessionAccountPhone } from '../lib/signupPhone';
import { OwnPhoneVerify } from './OwnPhoneVerify';

export function SenderPhoneGate({
  onSaved,
}: {
  onSaved: (phone: string) => void;
}) {
  const [readyPhone, setReadyPhone] = useState('');
  const [verified, setVerified] = useState('');

  useEffect(() => {
    let stop = false;
    void Promise.all([sessionAccountPhone(), sessionAuthPhone()]).then(([phone, authPhone]) => {
      if (stop) return;
      if (phone) setReadyPhone(phone);
      if (authPhone) setVerified(authPhone);
    });
    return () => {
      stop = true;
    };
  }, []);

  return (
    <div className="stack" data-testid="sender-phone-gate">
      <p className="notice">{INVITE_NEEDS_PHONE_COPY}</p>
      <p className="muted" style={{ margin: 0 }}>This is your own phone for the invite message. It is not saved as the home contact number.</p>
      {verified || readyPhone ? (
        <button
          className="btn"
          type="button"
          data-testid="sender-phone-continue"
          onClick={() => onSaved(verified || readyPhone)}
        >
          Use this number to send the invite
        </button>
      ) : null}
      <OwnPhoneVerify
        defaultPhone={readyPhone}
        label="Your phone"
        testId="sender-phone"
        onContactSaved={(phone) => setReadyPhone(phone)}
        onVerified={(phone) => {
          setReadyPhone(phone);
          onSaved(phone);
        }}
      />
    </div>
  );
}
