import { Link } from 'react-router-dom';
import { useToast } from '../components/ui';
import { MY_HOME_PATH, OPEN_MY_HOME_LABEL } from '../lib/myHome';
import { useHousehold } from '../lib/householdContext';
import { openAppFeedback } from '../lib/feedbackOpen';
import { registerPush } from '../lib/native';
import { useStore } from '../lib/store';
import { SettingsHubExtras } from './v3';
import { ScreenHeader } from '../components/V3Header';

export function SettingsPage() {
  const { demo } = useHousehold();
  const { state } = useStore();
  const toast = useToast();
  const helper = state.persona === 'provider';

  return (
    <div className="stack-lg settings-page" data-testid="settings-page">
      <ScreenHeader title="Account & Settings" sub="Alex Chen · (917) 555-0148" backTo="/" />
      <SettingsHubExtras />
      {helper ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Homes</h2>
          <p className="muted" style={{ margin: 0 }}>Notes and visits shared with you.</p>
          <Link className="btn" to="/sp/homes">Open homes</Link>
        </section>
      ) : (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>My home</h2>
          <p className="muted" style={{ margin: 0 }}>Photos, rooms, access, and notes live in one place.</p>
          <Link className="btn" to={MY_HOME_PATH} data-testid="open-my-home">{OPEN_MY_HOME_LABEL}</Link>
        </section>
      )}
      <section className="card stack" data-testid="settings-feedback">
        <h2 style={{ margin: 0 }}>Feedback</h2>
        <p className="muted" style={{ margin: 0 }}>Tell us what should change in Homebook. No account needed.</p>
        <button type="button" className="btn" onClick={() => openAppFeedback()}>
          Feedback
        </button>
      </section>
      {!demo ? (
        <section className="card stack" data-testid="settings-backup">
          <h2 style={{ margin: 0 }}>Back up</h2>
          <p className="muted" style={{ margin: 0 }}>Open this home on another phone, or transfer it.</p>
          <Link className="btn" to="/backup">Account recovery</Link>
        </section>
      ) : (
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
    </div>
  );
}
