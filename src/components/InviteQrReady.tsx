import { useEffect, useState } from 'react';
import { copyText } from './ui';

export function InviteQrReady({
  url,
  name,
  kind = 'qr',
}: {
  url: string;
  name: string;
  kind?: 'qr' | 'link';
}) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let stop = false;
    void import('qrcode')
      .then((QRCode) => QRCode.toDataURL(url, { width: 220, margin: 1 }))
      .then((image) => {
        if (!stop) setQr(image);
      })
      .catch(() => {
        if (!stop) setQr('');
      });
    return () => {
      stop = true;
    };
  }, [url]);

  return (
    <div className="stack" data-testid="invite-qr-ready">
      <p className="notice">{kind === 'link' ? `Link invite ready for ${name}. They can open the link to join.` : `QR invite ready for ${name}. They can scan this code to open it.`}</p>
      <div className="qr-wrap">
        {qr ? <img src={qr} alt={`Invite QR for ${name}`} width={168} height={168} data-testid="invite-qr-image" /> : <div className="skeleton" style={{ width: 168, height: 168 }} />}
      </div>
      <p className="muted invite-url-text" data-testid="invite-url-text">{url}</p>
      <button
        type="button"
        className="btn"
        data-testid="share-link"
        onClick={() => {
          const share = navigator.share?.bind(navigator);
          if (share) {
            void share({ title: 'Homebook invite', url, text: url }).catch(() => undefined);
            return;
          }
          void copyText(url).then((ok) => {
            setCopied(ok ? 'Copied!' : 'Copy failed');
            window.setTimeout(() => setCopied(''), 1800);
          });
        }}
      >
        Share link
      </button>
      <button
        type="button"
        className="btn btn-ghost"
        data-testid="share-copy"
        onClick={() => {
          void copyText(url).then((ok) => {
            setCopied(ok ? 'Copied!' : 'Copy failed');
            window.setTimeout(() => setCopied(''), 1800);
          });
        }}
      >
        {copied === 'Copied!' ? 'Copied!' : 'Copy link'}
      </button>
      {copied && copied !== 'Copied!' ? <p className="notice">{copied}</p> : null}
    </div>
  );
}
