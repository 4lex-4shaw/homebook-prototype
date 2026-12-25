import { useEffect, useRef, useState } from 'react';
import {
  formatInviteCountdown,
  providerInviteUrl,
  remainingInviteMs,
  sessionIsOpen,
  PROVIDER_INVITE_EVENT,
  type ProviderInviteSession,
} from '../lib/providerInviteSession';
import {
  consumeProviderInviteSession,
  createProviderInviteSession,
  getProviderInviteSession,
} from '../lib/providerInviteSessionRemote';
import { readMeta, readMode } from '../lib/householdCache';
import { supabase } from '../lib/supabaseClient';
import type { ProviderAccountProfile } from '../lib/providerIdentity';

export function OwnerInviteQrPanel({
  homeName,
  onCaptured,
}: {
  homeName: string;
  onCaptured: (profile: ProviderAccountProfile) => void;
}) {
  const [session, setSession] = useState<ProviderInviteSession | null>(null);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const captured = useRef(onCaptured);
  captured.current = onCaptured;

  const start = async () => {
    setBusy(true);
    setError('');
    setQr('');
    try {
      const created = await createProviderInviteSession(homeName);
      setSession(created);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The invite QR could not be created.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void start();
  }, [homeName]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!session?.token) return;
    let stop = false;
    const apply = (next: ProviderInviteSession) => {
      if (stop) return;
      setSession(next);
      if (next.status === 'captured' && next.profile) {
        void consumeProviderInviteSession(next.token);
        captured.current(next.profile);
      }
    };
    const poll = () => {
      void getProviderInviteSession(session.token).then(apply).catch(() => undefined);
    };
    poll();
    const pollTimer = window.setInterval(poll, 1500);
    const onLocal = () => poll();
    window.addEventListener(PROVIDER_INVITE_EVENT, onLocal);
    window.addEventListener('storage', onLocal);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    const homeId = readMode() === 'home' ? readMeta()?.homeId : '';
    if (homeId) {
      channel = supabase
        .channel(`provider-invite-${session.token}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'household', table: 'provider_invite_sessions', filter: `home_id=eq.${homeId}` },
          () => poll(),
        )
        .subscribe();
    }

    return () => {
      stop = true;
      window.clearInterval(pollTimer);
      window.removeEventListener(PROVIDER_INVITE_EVENT, onLocal);
      window.removeEventListener('storage', onLocal);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [session?.token]);

  useEffect(() => {
    if (!session?.token || !sessionIsOpen(session, now)) {
      setQr('');
      return;
    }
    let stop = false;
    const url = providerInviteUrl(session.token);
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
  }, [now, session]);

  const expired = Boolean(session && (!sessionIsOpen(session, now) || remainingInviteMs(session.expiresAt, now) <= 0));
  const url = session ? providerInviteUrl(session.token) : '';

  return (
    <div className="stack" data-testid="owner-invite-qr">
      <p className="muted" style={{ margin: 0 }}>
        Ask the provider to scan this QR. It expires in 15 minutes. After they share their profile, you will set the hourly rate for this home.
      </p>
      {session && !expired ? (
        <>
          <div className="qr-wrap">
            {qr ? <img src={qr} alt="Invite QR" width={184} height={184} data-testid="owner-invite-qr-image" /> : <div className="skeleton" style={{ width: 184, height: 184 }} />}
          </div>
          <p className="notice" data-testid="owner-invite-qr-countdown">
            Expires in {formatInviteCountdown(session.expiresAt, now)}
          </p>
          <p className="muted invite-url-text" data-testid="owner-invite-qr-url">{url}</p>
        </>
      ) : null}
      {expired ? (
        <p className="notice notice-bad" data-testid="owner-invite-qr-expired">This invite QR has expired.</p>
      ) : null}
      {error ? <p className="notice notice-bad">{error}</p> : null}
      {expired || error ? (
        <button className="btn" type="button" disabled={busy} onClick={() => void start()}>
          {busy ? 'Creating QR…' : 'Generate a new QR code'}
        </button>
      ) : (
        <p className="muted" data-testid="owner-invite-qr-waiting">Waiting for the provider to scan…</p>
      )}
    </div>
  );
}
