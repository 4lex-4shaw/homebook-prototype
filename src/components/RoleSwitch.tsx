import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { forgetAccountHomesCache, listAccountHomes, sessionSignedIn, type AccountHome } from '../lib/account';
import { forgetSideMeta, readMeta, readSideMeta } from '../lib/householdCache';
import { useHousehold } from '../lib/householdContext';
import { HomeRequestError } from '../lib/householdRemote';
import { HOMES_CHANGED_EVENT } from '../lib/removeHome';
import { lookupRoleHomes, roleSwitchStep } from '../lib/roleSwitch';
import {
  accountHomeKey,
  accountHomeLabel,
  accountHomeSide,
  currentRoleSide,
  headerRoleLabel,
  rememberRoleHome,
  type RoleSide,
} from '../lib/roleView';
import { useStore } from '../lib/store';
import { isListedProvider } from '../lib/providers';
import { classifySyncFailure } from '../lib/syncFailure';
import { Modal } from './ui';

const SWITCH_FAILED_COPY = 'Could not switch roles. Try again.';

/** Switches between Owner and Provider. Every signed-in account has both, with or without homes on each side. */
export function RoleSwitch({ variant = 'header' }: { variant?: 'header' | 'pill' }) {
  const { demo, epoch, openAccountHome, enterUnattachedRole, resumeRole } = useHousehold();
  const { state, setPersona } = useStore();
  const navigate = useNavigate();
  const meta = demo ? null : readMeta();
  const homeId = meta?.homeId;
  const label = headerRoleLabel({ demo, persona: state.persona, meta });
  const side = currentRoleSide({ persona: state.persona, meta });
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [chooser, setChooser] = useState<{ side: RoleSide; homes: AccountHome[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (demo) {
      setHomes([]);
      return;
    }
    if (homeId) rememberRoleHome(side, homeId);
    let stop = false;
    const load = async (fresh: boolean) => {
      try {
        if (!(await sessionSignedIn()) || stop) return;
        const rows = await listAccountHomes({ fresh });
        if (!stop) setHomes(rows);
      } catch (caught) {
        if (!stop) setError(caught instanceof Error ? caught.message : 'Could not load the homes on this account. Try again.');
      }
    };
    void load(false);
    const refresh = () => void load(true);
    window.addEventListener(HOMES_CHANGED_EVENT, refresh);
    return () => {
      stop = true;
      window.removeEventListener(HOMES_CHANGED_EVENT, refresh);
    };
  }, [demo, epoch, homeId, side]);

  const land = (next: RoleSide) => navigate(next === 'provider' ? '/sp' : '/');

  const openHome = async (home: AccountHome) => {
    const next = accountHomeSide(home);
    try {
      await openAccountHome(home);
    } catch (caught) {
      const message = caught instanceof HomeRequestError ? caught.serverMessage : caught instanceof Error ? caught.message : '';
      const failure = classifySyncFailure(message, home.role);
      if (failure.clear) {
        forgetSideMeta(home.id, [next]);
        forgetAccountHomesCache();
        setError(failure.message);
        return;
      }
      if (readSideMeta(next)?.homeId !== home.id || !resumeRole(next)) {
        setError(`Could not open ${home.name}. Check your connection and try again.`);
        return;
      }
    }
    rememberRoleHome(next, home.id);
    land(next);
  };

  const run = async (work: () => Promise<void> | void) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch {
      setError(SWITCH_FAILED_COPY);
    } finally {
      setBusy(false);
    }
  };

  const switchSide = () => run(async () => {
    const next: RoleSide = side === 'provider' ? 'owner' : 'provider';
    if (demo) {
      if (next === 'provider') setPersona('provider', state.providers.find((person) => isListedProvider(person))?.id);
      else setPersona('customer');
      land(next);
      return;
    }
    const lookup = await lookupRoleHomes(homes);
    if (lookup.status === 'ok') setHomes(lookup.homes);
    const step = roleSwitchStep(lookup, next, readSideMeta(next));
    if (step.kind === 'open') {
      await openHome(step.home);
      return;
    }
    if (step.kind === 'choose') {
      setChooser({ side: next, homes: step.homes });
      return;
    }
    if (step.kind === 'empty' || !resumeRole(next)) enterUnattachedRole(next);
    land(next);
  });

  const choose = (home: AccountHome) => run(async () => {
    setChooser(null);
    await openHome(home);
  });

  return (
    <>
      <button
        type="button"
        className={variant === 'pill' ? 'hb-pill role-pill' : 'role-switch'}
        data-testid={variant === 'pill' ? 'profile-role-toggle' : 'role-toggle'}
        aria-label={`Switch role, currently ${label}`}
        aria-busy={busy}
        disabled={busy}
        onClick={() => void switchSide()}
      >
        <span data-testid={variant === 'pill' ? undefined : 'home-topbar-role'}>{busy ? 'Switching…' : label}</span>
        <span aria-hidden> ▾</span>
      </button>
      {error ? <span className="notice role-switch-error" role="alert" data-testid="role-switch-error">{error}</span> : null}
      {chooser ? (
        <Modal title="Switch role" onClose={() => setChooser(null)}>
          <h2>Open a {chooser.side === 'owner' ? 'home you manage' : 'provider home'}</h2>
          <div className="stack">
            {chooser.homes.map((home) => (
              <button key={accountHomeKey(home)} type="button" className="btn btn-ghost" disabled={busy} onClick={() => void choose(home)}>
                {home.name} · {accountHomeLabel(home)}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
