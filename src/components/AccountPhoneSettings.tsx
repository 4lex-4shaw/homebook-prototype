import { useEffect, useState } from 'react';
import { sessionAccountPhone } from '../lib/signupPhone';
import { sessionAuthPhone } from '../lib/account';
import { PHONE_NOT_VERIFIED_COPY, formatDisplayPhone, signInPhoneStatusCopy } from '../lib/phoneSignIn';
import { phoneDigits } from '../lib/providers';
import { OwnPhoneVerify } from './OwnPhoneVerify';

export function AccountPhoneSettings() {
  const [verified, setVerified] = useState('');
  const [contact, setContact] = useState('');

  const refresh = () => {
    void sessionAuthPhone().then(setVerified);
    void sessionAccountPhone().then(setContact);
  };

  useEffect(() => {
    refresh();
  }, []);

  const contactUnverified = Boolean(contact) && (!verified || phoneDigits(contact) !== phoneDigits(verified));

  return (
    <section className="card stack" data-testid="settings-phone">
      <h2 style={{ margin: 0 }}>Phone sign-in</h2>
      <p className="muted" style={{ margin: 0 }} data-testid="settings-verified-phone">
        {signInPhoneStatusCopy(verified)}
      </p>
      {contactUnverified ? (
        <p className="notice" data-testid="settings-phone-unverified">
          {formatDisplayPhone(contact)} · {PHONE_NOT_VERIFIED_COPY}
        </p>
      ) : null}
      <OwnPhoneVerify
        defaultPhone={verified || contact}
        testId="settings-phone"
        allowSkip
        onContactSaved={() => refresh()}
        onVerified={() => refresh()}
      />
    </section>
  );
}
