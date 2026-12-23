import { Link, useNavigate } from 'react-router-dom';
import { signOutAccount, sessionEmail } from '../lib/account';
import { useEffect, useState } from 'react';
import { useToast } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { openAppFeedback } from '../lib/feedbackOpen';
import { registerPush } from '../lib/native';
import { useStore } from '../lib/store';
import { SettingsHubExtras } from './v3';
import { ScreenHeader } from '../components/V3Header';

export function SettingsPage() {
  const { demo, closeHome, phone } = useHousehold();
  const { state } = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const helper = state.persona === 'provider';
  const [email, setEmail] = useState('');
  useEffect(() => {
    void sessionEmail().then((value) => setEmail(value || ''));
  }, []);
  const profile = state.ownerProfile;
  const sub = demo
    ? 'Sample apartment'
    : [profile?.name || email || 'Account', profile?.phone || phone].filter(Boolean).join(' · ');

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
    </div>
  );
}
