import { useEffect, useState } from 'react';
import { providerSharePayload, providerShareUrl } from '../lib/providerIdentity';
import { myProviderAccount } from '../lib/providerIdentityRemote';

export function ProviderQrShare() {
  const [shareCode, setShareCode] = useState('');
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let stop = false;
    void myProviderAccount()
      .then(async (account) => {
        if (stop || !account?.shareCode) return;
        setShareCode(account.shareCode);
        const QRCode = await import('qrcode');
        const image = await QRCode.toDataURL(providerSharePayload(account.shareCode), { width: 184, margin: 1 });
        if (!stop) setQr(image);
      })
      .catch((caught: unknown) => {
        if (!stop) setError(caught instanceof Error ? caught.message : 'Could not load your Provider QR.');
      });
    return () => {
      stop = true;
    };
  }, []);

  return (
    <div className="card stack" data-testid="provider-qr-share">
      <strong>Your Provider QR</strong>
      <p className="muted" style={{ margin: 0 }}>
        A homeowner can use Add Service Provider, turn on Use QR code, and show a 15-minute invite QR. Scan that code to share your name, services, phone, and email. Hourly rate is set by each home.
      </p>
      {qr ? <img src={qr} alt="Provider QR" width={168} height={168} data-testid="provider-qr-image" /> : <div className="skeleton" style={{ width: 168, height: 168 }} />}
      {shareCode ? <span className="hb-pill hb-mono" data-testid="provider-share-code-value">CODE: {shareCode}</span> : null}
      {shareCode ? (
        <p className="faint" style={{ margin: 0 }}>{providerShareUrl(shareCode, typeof window === 'undefined' ? '' : window.location.origin, import.meta.env.BASE_URL || '/')}</p>
      ) : null}
      {error ? <p className="notice">{error}</p> : null}
    </div>
  );
}
