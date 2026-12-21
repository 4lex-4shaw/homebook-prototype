import { useEffect, useState } from 'react';
import { parseWifiSecret, wifiQrDataUrl, wifiQrPayload } from '../lib/wifiQr';

export function WifiQrCard({ value }: { value: string }) {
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
    <figure className="wifi-qr card" data-testid="wifi-qr">
      {src ? <img src={src} alt={`Wi-Fi QR for ${network.ssid}`} width={180} height={180} /> : <div className="skeleton" style={{ width: 180, height: 180 }} />}
      <figcaption>
        <strong>{network.ssid}</strong>
        <span className="muted" style={{ display: 'block' }}>Scan to join</span>
        <span className="faint" hidden>{wifiQrPayload(network)}</span>
      </figcaption>
    </figure>
  );
}
