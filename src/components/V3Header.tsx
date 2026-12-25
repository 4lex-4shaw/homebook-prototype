import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { listAccountHomes, sessionSignedIn, type AccountHome } from '../lib/account';
import { readMeta } from '../lib/householdCache';
import { useHousehold } from '../lib/householdContext';
import {
  accountHomeLabel,
  accountHomeSide,
  canShowRoleToggle,
  currentRoleSide,
  headerRoleLabel,
  rememberRoleHome,
  roleSwitchPlan,
  type RoleSide,
} from '../lib/roleView';
import { notificationsFor, useStore } from '../lib/store';
import { providerById } from '../data/load';
import { PhotoImg } from './PhotoImg';
import { usableHouseholdPhoto } from '../lib/photoUpload';
import { Modal } from './ui';
import { HOMES_CHANGED_EVENT } from '../lib/removeHome';

export function HomeTopBar() {
  const { demo, epoch, openAccountHome, enterUnattachedRole } = useHousehold();
  const { state, setPersona } = useStore();
  const navigate = useNavigate();
  const unread = notificationsFor(state).filter((note) => !note.read).length;
  const provider = providerById(state.activeSpId);
  const meta = demo ? null : readMeta();
  const label = headerRoleLabel({ demo, persona: state.persona, meta });
  const profileTo = state.persona === 'provider' ? '/sp/profile' : '/profile';
  const initial = (state.persona === 'provider' ? provider?.name : state.ownerProfile?.name || 'A')?.slice(0, 1) || 'A';
  const [homes, setHomes] = useState<AccountHome[]>([]);
  const [chooser, setChooser] = useState<AccountHome[] | null>(null);
  const [chooserSide, setChooserSide] = useState<RoleSide>('owner');
  const [busy, setBusy] = useState(false);
  const side = currentRoleSide({ persona: state.persona, meta });
  const canToggle = canShowRoleToggle();

  useEffect(() => {
    if (demo) {
      setHomes([]);
      return;
    }
    if (meta?.homeId) rememberRoleHome(side, meta.homeId);
    let stop = false;
    void sessionSignedIn().then(async (signedIn) => {
      if (!signedIn || stop) return;
      try {
        const rows = await listAccountHomes();
        if (!stop) setHomes(rows);
      } catch {
        /* Keep the last successful list. A failed lookup is not an empty account. */
      }
    });
    const refresh = () => {
      void sessionSignedIn().then(async (signedIn) => {
        if (!signedIn || stop) return;
        try {
          const rows = await listAccountHomes({ fresh: true });
          if (!stop) setHomes(rows);
        } catch {
          /* Keep the last successful list. A failed lookup is not an empty account. */
        }
      });
    };
    window.addEventListener(HOMES_CHANGED_EVENT, refresh);
    return () => {
      stop = true;
      window.removeEventListener(HOMES_CHANGED_EVENT, refresh);
    };
  }, [demo, epoch, meta?.homeId, side]);

  const openHome = async (home: AccountHome) => {
    setBusy(true);
    try {
      await openAccountHome(home);
      rememberRoleHome(accountHomeSide(home), home.id);
      setChooser(null);
      navigate(home.role === 'provider' ? '/sp' : '/');
    } finally {
      setBusy(false);
    }
  };

  const switchSide = async () => {
    if (busy) return;
    if (demo) {
      if (side === 'provider') {
        setPersona('customer');
        navigate('/');
        return;
      }
      const first = state.providers.find((person) => !person.removedAt);
      setPersona('provider', first?.id);
      navigate('/sp');
      return;
    }
    const nextSide: RoleSide = side === 'provider' ? 'owner' : 'provider';
    setBusy(true);
    try {
      let rows = homes;
      try {
        rows = await listAccountHomes();
        setHomes(rows);
      } catch {
        rows = homes;
        if (!homes.length) return;
      }
      if (rows.length === 0) {
        if (meta?.homeId && !meta.unattached) return;
        if (homes.length > 0) rows = homes;
      }
      const plan = roleSwitchPlan(rows, nextSide);
      if (plan.kind === 'open' && plan.homes.length === 1) {
        await openHome(plan.homes[0]);
        return;
      }
      if (plan.kind === 'open') {
        setChooserSide(nextSide);
        setChooser(plan.homes);
        return;
      }
      if (rows.length === 0 && meta?.homeId && !meta.unattached) return;
      enterUnattachedRole(plan.side);
      navigate(plan.side === 'provider' ? '/sp' : '/');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="v3-homebar">
      <div className="person">
        <span className="home-mark" aria-hidden>⌂</span>
        <div>
          <strong data-testid="home-topbar-title">Your Homebook</strong>
          {canToggle ? (
            <button
              type="button"
              className="role-switch"
              data-testid="role-toggle"
              aria-label={`Switch role, currently ${label}`}
              disabled={busy}
              onClick={() => void switchSide()}
            >
              <span data-testid="home-topbar-role">{label}</span>
              <span aria-hidden> ▾</span>
            </button>
          ) : (
            <div className="faint" data-testid="home-topbar-role">{label}</div>
          )}
        </div>
      </div>
      <div className="v3-homebar-actions">
        <Link to="/notifications" className="icon-btn phone-only" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
          <span aria-hidden>🔔</span>
          {unread > 0 ? <span className="badge">{unread}</span> : null}
        </Link>
        <Link to={profileTo} className="v3-avatar" aria-label="Profile">{initial}</Link>
      </div>
      {chooser ? (
        <Modal title="Switch role" onClose={() => setChooser(null)}>
          <h2>Open a {chooserSide === 'owner' ? 'home you manage' : 'provider home'}</h2>
          <div className="stack">
            {chooser.map((home) => (
              <button key={`${home.id}:${home.role}`} type="button" className="btn btn-ghost" disabled={busy} onClick={() => void openHome(home)}>
                {home.name} · {accountHomeLabel(home)}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

export function ScreenHeader({
  title,
  sub,
  backTo,
  useHistoryBack = false,
  right,
}: {
  title: string;
  sub?: string;
  backTo?: string;
  useHistoryBack?: boolean;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  const handleBack = () => {
    if (useHistoryBack && window.history.length > 1) {
      navigate(-1);
      return;
    }
    if (backTo) navigate(backTo);
  };
  return (
    <header className="v3-screenhead">
      {backTo ? (
        useHistoryBack ? (
          <button type="button" className="v3-back" aria-label="Back" onClick={handleBack}>← Back</button>
        ) : (
          <Link to={backTo} className="v3-back" aria-label="Back">← Back</Link>
        )
      ) : null}
      <div className="v3-screenhead-row">
        <div>
          <h1 className="v3-title">{title}</h1>
          {sub ? <p className="v3-sub">{sub}</p> : null}
        </div>
        {right ? <div className="v3-screenhead-right">{right}</div> : null}
      </div>
    </header>
  );
}

export function PhotoAvatar({
  name,
  tone = 'sage',
  src,
  emoji,
  size,
  camera,
}: {
  name: string;
  tone?: 'sage' | 'warn' | 'muted' | 'blue' | 'pink' | 'plain';
  src?: string;
  emoji?: string;
  size?: number;
  camera?: boolean;
}) {
  const initial = name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.46) } : undefined;
  const photoSrc = usableHouseholdPhoto(src);
  const localPhoto = Boolean(photoSrc && (photoSrc.startsWith('/') || photoSrc.includes('/avatars/')));
  const face = photoSrc ? (
    <span className={`v3-photo-avatar tone-${tone}`} style={style} aria-hidden>
      {localPhoto ? <img src={photoSrc} alt="" /> : <PhotoImg src={photoSrc} alt="" />}
    </span>
  ) : (
    <span className={`v3-photo-avatar tone-${tone}`} style={style} aria-hidden>{emoji || initial}</span>
  );
  if (!camera) return face;
  return (
    <span className="v3-avatar-wrap">
      {face}
      <span className="v3-avatar-cam" aria-hidden>📷</span>
    </span>
  );
}

export const DEMO_PROVIDER_PHOTOS: Record<string, { emoji: string; tone: 'sage' | 'warn' | 'muted' | 'blue' }> = {
  'sp-maria': { emoji: '👩🏽', tone: 'sage' },
  'sp-jordan': { emoji: '🧑🏾', tone: 'warn' },
  'sp-lena': { emoji: '👩🏼', tone: 'blue' },
  'sp-sam': { emoji: '👨🏿', tone: 'muted' },
};
