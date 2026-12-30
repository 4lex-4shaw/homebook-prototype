import { Link, useNavigate } from 'react-router-dom';
import { signOutAccount, sessionEmail } from '../lib/account';
import { useEffect, useState } from 'react';
import { useToast } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { openAppFeedback } from '../lib/feedbackOpen';
import { clearAllBrowserCaches, dispatchAppResume, fetchRemoteVersion, forceRefreshApp, isBuildStale } from '../lib/appUpdate';
import { isNativePlatform } from '../lib/native/platform';
import { registerPush } from '../lib/native';
import { useStore } from '../lib/store';
import { SettingsHubExtras } from './v3';
import { ScreenHeader } from '../components/V3Header';
import { AccountPhoneSettings } from '../components/AccountPhoneSettings';

export function SettingsPage() {
  const { demo, closeHome, phone } = useHousehold();
  const { state } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const helper = state.persona === 'provider';
  const [email, setEmail] = useState('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  useEffect(() => {
    void sessionEmail().then((value) => setEmail(value || ''));
  }, []);
  const profile = state.ownerProfile;
  const sub = demo
    ? 'Sample apartment'
    : [profile?.name || email || 'Account', profile?.phone || phone].filter(Boolean).join(' · ');
  const buildShort = (__APP_BUILD_ID__ || __APP_COMMIT__ || 'local').slice(0, 12);

  const refreshApp = async () => {
    setCheckingUpdate(true);
    try {
      dispatchAppResume();
      if (isNativePlatform()) {
        await clearAllBrowserCaches();
        toast('Refreshed app data and cleared cached files.');
        return;
      }
      const remote = await fetchRemoteVersion(import.meta.env.BASE_URL);
      if (remote && isBuildStale(__APP_BUILD_ID__, remote.buildId)) {
        toast('New version found — updating now…');
        await forceRefreshApp({ buildId: remote.buildId, unregisterSw: true, bypassGuard: true });
        return;
      }
      await forceRefreshApp({ buildId: `manual-${Date.now()}`, unregisterSw: true, bypassGuard: true });
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="stack-lg settings-page" data-testid="settings-page" style={{ paddingBottom: 28 }}>
      <ScreenHeader title="Account & Settings" sub={sub} backTo="/" />
      <SettingsHubExtras />
      <button type="button" className="btn btn-ghost" hidden onClick={() => openAppFeedback()}>Feedback</button>
      {helper ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Homes</h2>
          <p className="muted" style={{ margin: 0 }}>Notes and visits shared with you.</p>
          <Link className="btn" to="/sp/homes">Open homes</Link>
        </section>
      ) : null}
      {!demo ? (
        <section className="card stack" data-testid="settings-backup">
          <h2 style={{ margin: 0 }}>Back up</h2>
          <p className="muted" style={{ margin: 0 }}>Open this home on another phone, or transfer it.</p>
          <Link className="btn" to="/backup">Account recovery</Link>
        </section>
      ) : null}
      {!demo ? <AccountPhoneSettings /> : null}
      {!demo ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Account</h2>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              void signOutAccount().finally(() => {
                closeHome();
                navigate('/');
              });
            }}
          >
            Sign out
          </button>
        </section>
      ) : null}
      {!demo ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Alerts</h2>
          <p className="muted" style={{ margin: 0 }}>Get a ping when someone checks in, flags a supply, or sends a receipt.</p>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => {
              void registerPush().then((status) => {
                if (status === 'native' || status === 'web') {
                  toast('Alerts are on for this device.');
                } else if (status === 'denied') {
                  toast('Alerts are off on this device.');
                } else {
                  toast('Alerts are not available on this device.');
                }
              });
            }}
          >
            Turn on alerts
          </button>
        </section>
      ) : null}
      <section className="card stack" data-testid="settings-updates">
        <div className="split">
          <h2 style={{ margin: 0 }}>App version</h2>
          <span className="hb-pill hb-mono">v{__APP_VERSION__} · {buildShort}</span>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Clear cached files and load the latest version and home data.
        </p>
        <button
          type="button"
          className="btn btn-soft"
          disabled={checkingUpdate}
          onClick={() => void refreshApp()}
        >
          {checkingUpdate ? 'Checking for updates…' : 'Check for updates & refresh'}
        </button>
      </section>
    </div>
  );
}
