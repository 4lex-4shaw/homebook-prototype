import { Link } from 'react-router-dom';
import { PageHeader, useToast } from '../components/ui';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { BackupPage } from './onboarding';
import { useHousehold } from '../lib/householdContext';
import { openAppFeedback } from '../lib/feedbackOpen';
import { registerPush } from '../lib/native';

export function SettingsPage() {
  const { demo } = useHousehold();
  const toast = useToast();

  return (
    <div className="stack-lg settings-page" data-testid="settings-page">
      <PageHeader kicker="Account" title="Settings" lede="Home details, support, and sign-in." />
      <section className="card stack">
        <h2 style={{ margin: 0 }}>My home</h2>
        <p className="muted" style={{ margin: 0 }}>Photos, rooms, access, and notes live in one place.</p>
        <Link className="btn" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
      </section>
      <section className="card stack" data-testid="settings-feedback">
        <h2 style={{ margin: 0 }}>Feedback</h2>
        <p className="muted" style={{ margin: 0 }}>Tell us what should change in Homebook. No account needed.</p>
        <button type="button" className="btn" onClick={() => openAppFeedback()}>
          Feedback
        </button>
      </section>
      {!demo ? <BackupPage /> : (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Demo</h2>
          <p className="muted">This sample apartment stays in this browser.</p>
        </section>
      )}
      <section className="card stack">
        <h2 style={{ margin: 0 }}>Alerts</h2>
        <p className="muted" style={{ margin: 0 }}>Get a ping when someone checks in, flags a supply, or sends a receipt.</p>
        <button
          type="button"
          className="btn btn-soft"
          onClick={() => {
            void registerPush().then((status) => {
              toast(status === 'denied' ? 'Alerts are off on this device.' : 'Alerts are on for this device.');
            });
          }}
        >
          Turn on alerts
        </button>
      </section>
    </div>
  );
}
