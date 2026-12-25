import { useEffect, useRef, useState } from 'react';
import { draftFromProviderAccount, shareCodeFromScan, type ProviderAccountLookup } from '../lib/providerIdentity';
import { lookupProviderAccount } from '../lib/providerIdentityRemote';
import type { ProviderDraft } from '../lib/providers';

export function AddProviderQrPanel({
  onFilled,
}: {
  onFilled: (draft: ProviderDraft, account: ProviderAccountLookup) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('Point the camera at the provider’s QR, or paste their share code.');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const applyCode = async (raw: string) => {
    const shareCode = shareCodeFromScan(raw);
    if (!shareCode) {
      setError('That QR does not contain a provider share code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const account = await lookupProviderAccount({ shareCode });
      onFilled(draftFromProviderAccount(account), account);
      setStatus(`Filled ${account.profile.name || 'this provider'} from their Provider account.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That provider QR could not be read.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let stop = false;
    let stream: MediaStream | null = null;
    const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
    void navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } }).then((media) => {
      if (stop) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        void videoRef.current.play();
      }
      if (!Detector) {
        setStatus('This browser cannot scan QR codes. Paste the provider share code instead.');
        return;
      }
      const detector = new Detector({ formats: ['qr_code'] });
      const tick = () => {
        if (stop || !videoRef.current) return;
        void detector.detect(videoRef.current).then((rows) => {
          const raw = rows[0]?.rawValue ?? '';
          if (shareCodeFromScan(raw)) void applyCode(raw);
          else window.setTimeout(tick, 400);
        }).catch(() => window.setTimeout(tick, 800));
      };
      tick();
    }).catch(() => setStatus('Camera access was blocked. Paste the provider share code instead.'));
    return () => {
      stop = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="stack" data-testid="add-provider-qr">
      <div className="scan-frame" style={{ minHeight: 180 }}>
        <video ref={videoRef} muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <p className="muted" style={{ margin: 0 }}>{status}</p>
      <label className="field">
        <span className="field-label">Provider share code</span>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder="Paste the code from their Provider QR"
          data-testid="provider-share-code"
          aria-label="Provider share code"
        />
      </label>
      {error ? <p className="notice notice-bad">{error}</p> : null}
      <button
        className="btn"
        type="button"
        disabled={busy}
        onClick={() => void applyCode(code)}
      >
        {busy ? 'Reading QR…' : 'Fill from QR'}
      </button>
    </div>
  );
}
