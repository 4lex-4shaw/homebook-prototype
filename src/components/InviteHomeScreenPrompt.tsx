import { useEffect, useState } from 'react';
import {
  canInstallPrompt,
  installMode,
  isIosDevice,
  isStandaloneApp,
  subscribeInstall,
  type InstallMode,
} from '../lib/install';
import { buildRestoreTicket } from '../lib/restoreHandoff';
import {
  HOME_SCREEN_ANDROID_COPY,
  HOME_SCREEN_STORAGE_COPY,
  shouldOfferInviteHomeScreenPrompt,
} from '../lib/inviteHomeScreen';
import {
  HOME_SCREEN_SIGN_IN_CLAIM_COPY,
  HOME_SCREEN_SIGN_IN_CLAIM_TITLE,
  HOME_SCREEN_SIGN_IN_CODE_FAILED,
  HOME_SCREEN_SIGN_IN_CODE_LABEL,
  HOME_SCREEN_SIGN_IN_COPIED,
  HOME_SCREEN_SIGN_IN_COPY_BUTTON,
  HOME_SCREEN_SIGN_IN_PASTE_BUTTON,
  HOME_SCREEN_SIGN_IN_PREPARING,
  HOME_SCREEN_SIGN_IN_PROMPT_COPY,
  HOME_SCREEN_SIGN_IN_PROMPT_TITLE,
} from '../lib/restoreHoldCopy';
import { cleanHomebookAppUrl } from '../lib/safariHandoff';
import { supabase } from '../lib/supabaseClient';

const AUTH_REFRESH_EVENTS = new Set(['SIGNED_IN', 'TOKEN_REFRESHED', 'INITIAL_SESSION']);

export function InviteHomeScreenPrompt({
  demo = false,
  sessionEpoch = 0,
}: {
  demo?: boolean;
  sessionEpoch?: number;
}) {
  const [mode, setMode] = useState<InstallMode>('manual');
  const [ticket, setTicket] = useState('');
  const [message, setMessage] = useState('');
  const offer = shouldOfferInviteHomeScreenPrompt();

  useEffect(() => {
    const read = () => {
      setMode(installMode({ standalone: isStandaloneApp(), ios: isIosDevice(), canPrompt: canInstallPrompt() }));
    };
    read();
    return subscribeInstall(read);
  }, []);

  useEffect(() => {
    if (!offer || demo) return;
    let stop = false;
    const refresh = () => {
      void buildRestoreTicket('/').then((value) => {
        if (!stop && value) setTicket(value);
      });
    };
    refresh();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (AUTH_REFRESH_EVENTS.has(event) || session) refresh();
    });
    return () => {
      stop = true;
      data.subscription.unsubscribe();
    };
  }, [demo, offer, sessionEpoch]);

  useEffect(() => {
    if (!offer || mode === 'installed') return;
    const prompt = document.querySelector('[data-testid="invite-homescreen-prompt"]');
    if (prompt && typeof prompt.scrollIntoView === 'function') {
      prompt.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [mode, offer]);

  if (!offer || mode === 'installed') return null;

  return (
    <section className="card stack" data-testid="invite-homescreen-prompt">
      <p className="kicker">Home Screen</p>
      <h2 style={{ margin: 0 }}>{HOME_SCREEN_SIGN_IN_PROMPT_TITLE}</h2>
      <p className="muted" style={{ margin: 0 }}>{HOME_SCREEN_SIGN_IN_PROMPT_COPY}</p>
      <p className="muted" style={{ margin: 0 }}>
        After Homebook is on the Home Screen, open {cleanHomebookAppUrl()} from that icon.
      </p>
      <p className="muted" style={{ margin: 0 }}>{isIosDevice() ? HOME_SCREEN_STORAGE_COPY : HOME_SCREEN_ANDROID_COPY}</p>
      {demo ? (
        <p className="muted" style={{ margin: 0 }}>This demo invite stays in this browser. A live invite shows a sign-in code you can paste in the Home Screen app.</p>
      ) : ticket ? (
        <>
          <label className="field">
            <span className="field-label">{HOME_SCREEN_SIGN_IN_CODE_LABEL}</span>
            <textarea readOnly value={ticket} rows={4} data-testid="invite-homescreen-ticket" />
          </label>
          <button
            type="button"
            className="btn"
            data-testid="invite-homescreen-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(ticket).catch(() => undefined);
              setMessage(HOME_SCREEN_SIGN_IN_COPIED);
            }}
          >
            {HOME_SCREEN_SIGN_IN_COPY_BUTTON}
          </button>
        </>
      ) : (
        <p className="muted">{HOME_SCREEN_SIGN_IN_PREPARING}</p>
      )}
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}

export function InviteHomeScreenClaim() {
  const [paste, setPaste] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isStandaloneApp()) return null;

  return (
    <section className="card stack" data-testid="invite-homescreen-claim">
      <p className="kicker">Home Screen</p>
      <h2 style={{ margin: 0 }}>{HOME_SCREEN_SIGN_IN_CLAIM_TITLE}</h2>
      <p className="muted" style={{ margin: 0 }}>{HOME_SCREEN_SIGN_IN_CLAIM_COPY}</p>
      <label className="field">
        <span className="field-label">{HOME_SCREEN_SIGN_IN_CODE_LABEL}</span>
        <textarea value={paste} onChange={(event) => setPaste(event.target.value)} rows={3} data-testid="invite-homescreen-paste" />
      </label>
      <button
        type="button"
        className="btn"
        disabled={busy || !paste.trim()}
        onClick={() => {
          setBusy(true);
          setMessage('');
          void import('../lib/restoreHandoff')
            .then(({ claimRestoreTicket }) => claimRestoreTicket(paste))
            .then(() => {
              window.location.hash = '#/';
              window.location.reload();
            })
            .catch((caught: unknown) => {
              const raw = caught instanceof Error ? caught.message : '';
              setMessage(!raw || /restore ticket/i.test(raw) ? HOME_SCREEN_SIGN_IN_CODE_FAILED : raw);
            })
            .finally(() => setBusy(false));
        }}
      >
        {busy ? 'Opening…' : HOME_SCREEN_SIGN_IN_PASTE_BUTTON}
      </button>
      {message ? <p className="notice">{message}</p> : null}
    </section>
  );
}
