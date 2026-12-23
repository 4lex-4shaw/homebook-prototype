export interface WifiNetwork {
  ssid: string;
  password: string;
  security?: 'WPA' | 'WEP' | 'nopass';
}

function escapeWifi(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

/** Standard Wi-Fi QR payload a phone camera can join. */
export function wifiQrPayload(network: WifiNetwork): string {
  const security = network.security ?? (network.password ? 'WPA' : 'nopass');
  return `WIFI:T:${security};S:${escapeWifi(network.ssid)};P:${escapeWifi(network.password)};;`;
}

export function parseWifiSecret(value: string): WifiNetwork {
  const named = value.match(/Network:\s*([^.\n]+).*Password:\s*([^\s,]+)/i);
  if (named) return { ssid: named[1].trim(), password: named[2].trim(), security: 'WPA' };
  const dotted = value.split('·').map((part) => part.trim());
  if (dotted.length >= 2) return { ssid: dotted[0], password: dotted[1], security: 'WPA' };
  const slash = value.split('/');
  if (slash.length >= 2) return { ssid: slash[0].trim(), password: slash[1].trim(), security: 'WPA' };
  return { ssid: value.trim() || 'Home', password: '', security: 'nopass' };
}

export async function wifiQrDataUrl(network: WifiNetwork): Promise<string> {
  return qrDataUrl(wifiQrPayload(network));
}

export async function qrDataUrl(payload: string): Promise<string> {
  const QRCode = await import('qrcode');
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 240,
    color: { dark: '#165B33', light: '#FFFFFF' },
  });
}
