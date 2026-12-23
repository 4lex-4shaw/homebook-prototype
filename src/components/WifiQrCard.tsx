import { useEffect, useState } from 'react';
import { parseWifiSecret, wifiQrDataUrl, wifiQrPayload } from '../lib/wifiQr';

export function WifiQrCard({ value, compact = false }: { value: string; compact?: boolean }) {
  const network = parseWifiSecret(value);
  const [src, setSrc] = useState('');
  useEffect(() => {
    let stop = false;
    void wifiQrDataUrl(network).then((url) => {
      if (!stop) setSrc(url);
    }).catch(() => undefined);
    return () => {
      stop = true;
    };
  }, [network.ssid, network.password, network.security]);
  return (
    <figure className={`wifi-qr${compact ? ' is-compact' : ' card'}`} data-testid="wifi-qr">
      {src ? <img src={src} alt={`Wi-Fi QR for ${network.ssid}`} width={compact ? 54 : 180} height={compact ? 54 : 180} /> : <div className="skeleton" style={{ width: compact ? 54 : 180, height: compact ? 54 : 180 }} />}
      {compact ? <span className="faint" hidden>{network.ssid} · {network.password}</span> : (
        <figcaption>
          <strong>{network.ssid}</strong>
          <span className="muted" style={{ display: 'block' }}>Scan to join</span>
          <span className="faint" hidden>{wifiQrPayload(network)}</span>
        </figcaption>
      )}
    </figure>
  );
}
