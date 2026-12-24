import { useState } from 'react';
import { copyText } from './ui';
import { emailHref, smsHref, whatsappHref } from '../lib/shareInvite';

export function ShareActions({
  contact,
  subject,
  text,
  url,
  onWhatsApp,
  onEmail,
}: {
  contact: string;
  subject: string;
  text: string;
  url: string;
  onWhatsApp?: () => void;
  onEmail?: () => void;
}) {
  const [copied, setCopied] = useState('');
  const body = `${text}\n${url}`.trim();
  const email = contact.includes('@');
  const phone = !email && contact.replace(/\D/g, '').length >= 7;

  const copy = async (label: string, value: string) => {
    const ok = await copyText(value);
    setCopied(ok ? label : 'Copy failed');
    window.setTimeout(() => setCopied(''), 1800);
  };

  return (
    <div className="stack" data-testid="share-actions">
      <div className="cluster share-actions-row">
        {email ? (
          <a className="btn" data-testid="share-email" href={emailHref(contact, subject, body)} onClick={() => onEmail?.()}>
            Open in Mail
          </a>
        ) : phone ? (
          <>
            <a className="btn" data-testid="share-whatsapp" href={whatsappHref(contact, body)} onClick={() => onWhatsApp?.()}>WhatsApp</a>
            <a className="btn btn-soft" data-testid="share-sms" href={smsHref(contact, body)}>Messages</a>
          </>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          data-testid="share-copy"
          onClick={() => void copy('Copied!', url)}
        >
          {copied === 'Copied!' ? 'Copied!' : 'Copy link'}
        </button>
      </div>
      {copied && copied !== 'Copied!' ? <p className="notice">{copied}</p> : null}
    </div>
  );
}
