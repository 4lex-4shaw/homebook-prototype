import { useEffect, useRef, useState } from 'react';
import { EMAIL_RATE_LIMIT_COPY, RESEND_SENT_COPY, resendConfirmation, resendCooldownRemaining } from '../lib/account';

function keepCooldown(message: string): boolean {
  return message === EMAIL_RATE_LIMIT_COPY || message.startsWith('Too many');
}

export function ResendConfirmation({ email, disabled = false }: { email: string; disabled?: boolean }) {
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const remaining = resendCooldownRemaining(sentAt, now);
  const seconds = Math.ceil(remaining / 1000);

  useEffect(() => {
    if (sentAt == null) return;
    const id = window.setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (resendCooldownRemaining(sentAt, next) <= 0) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [sentAt]);

  const send = () => {
    if (sending.current || disabled || !email.trim() || resendCooldownRemaining(sentAt, Date.now()) > 0) return;
    sending.current = true;
    const started = Date.now();
    setSentAt(started);
    setNow(started);
    setBusy(true);
    setMessage('');
    setFailed(false);
    void resendConfirmation(email)
      .then(() => {
        setFailed(false);
        setMessage(RESEND_SENT_COPY);
      })
      .catch((caught: unknown) => {
        const text = caught instanceof Error ? caught.message : 'Could not resend the confirmation email.';
        setFailed(true);
        setMessage(text);
        if (!keepCooldown(text)) setSentAt(null);
      })
      .finally(() => {
        sending.current = false;
        setBusy(false);
      });
  };

  return (
    <div className="stack">
      <button
        className="btn btn-small btn-ghost"
        type="button"
        data-testid="resend-confirmation"
        disabled={disabled || busy || remaining > 0 || !email.trim()}
        onClick={send}
      >
        Resend confirmation email
      </button>
      {seconds > 0 ? <p className="faint" style={{ margin: 0 }}>You can resend in {seconds}s.</p> : null}
      {message ? (
        <p className={failed ? 'notice' : 'muted'} style={{ margin: 0 }} role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
