import { useState } from 'react';
import { copyText } from './ui';
import { emailHref, smsHref, whatsappHref } from '../lib/shareInvite';

export function ShareActions({
  contact,
  subject,
  text,
  url,
}: {
  contact: string;
  subject: string;
  text: string;
  url: string;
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
      <div className="cluster">
        {email ? (
          <a className="btn" data-testid="share-email" href={emailHref(contact, subject, body)}>
            Open in Mail
          </a>
        ) : phone ? (
          <>
            <a className="btn" data-testid="share-sms" href={smsHref(contact, body)}>Text</a>
            <a className="btn btn-soft" data-testid="share-whatsapp" href={whatsappHref(contact, body)}>WhatsApp</a>
          </>
        ) : null}
        <button
          type="button"
          className="btn btn-ghost"
          data-testid="share-copy"
          onClick={() => void copy('Copied!', phone ? body : url)}
        >
          {copied === 'Copied!' ? 'Copied!' : phone ? 'Copy text & link' : 'Copy link'}
        </button>
      </div>
      {copied && copied !== 'Copied!' ? <p className="notice">{copied}</p> : null}
    </div>
  );
}
