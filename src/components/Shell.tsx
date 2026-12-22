import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  Home,
  House,
  Inbox,
  MessageSquare,
  Settings,
  Users,
  Wallet,
} from 'lucide-react';
import { HOME_CLIENT_ID, alex, providerById } from '../data/load';
import { packetLinkLabel } from '../lib/honest';
import { useHousehold } from '../lib/householdContext';
import { notificationsFor, useStore } from '../lib/store';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import type { Persona } from '../lib/types';
import { kindLabel } from '../lib/types';
import { Avatar, Modal } from './ui';
import { FlowProvider, useOverlayStep } from '../lib/useFlowStep';
import { primaryNav, type NavIcon, type ShellName } from '../shells/nav';
import { MY_HOME_PATH } from '../lib/myHome';
import { messageIsUnread } from '../lib/homeMessages';
import { conversationFor } from '../lib/inbox';
import { openAppFeedback } from '../lib/feedbackOpen';
import { AppFeedback } from './AppFeedback';
import { FeedbackThanks } from './FeedbackThanks';

const ICONS: Record<NavIcon, typeof Home> = {
  today: Home,
  inbox: Inbox,
  house: House,
  schedule: CalendarDays,
  people: Users,
  homes: Building2,
  pay: Wallet,
};

function useShellName(): ShellName {
  const [shell, setShell] = useState<ShellName>(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 960px)').matches ? 'desktop' : 'phone',
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 960px)');
    const apply = () => setShell(media.matches ? 'desktop' : 'phone');
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, []);
  return shell;
}

export function Shell() {
  return (
    <FlowProvider>
      <ShellFrame />
    </FlowProvider>
  );
}

function ShellFrame() {
  const { state, setPersona, reset } = useStore();
  const { demo, name, address, syncLabel, leaveDemo } = useHousehold();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    document.querySelector('.main')?.scrollTo(0, 0);
  }, [location.pathname]);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  useOverlayStep(personaOpen ? 'switch-persona' : resetOpen ? 'reset-demo' : null);
  const unread = notificationsFor(state).filter((note) => !note.read).length;
  const pendingKb = state.persona === 'customer' ? proposalsWaitingOnHomeowner(state.kbProposals).length : 0;
  const unreadInbox = state.providers.reduce((count, provider) => {
    const { messages } = conversationFor(state, provider.id);
    const last = messages[messages.length - 1];
    return count + (last && messageIsUnread(last, state.persona) ? 1 : 0);
  }, 0);
  const provider = providerById(state.activeSpId);
  const shell = useShellName();
  const nav = primaryNav(state.persona, shell);
  const phoneTabs = showPhoneTabs(location.pathname, location.search, state.persona);
  const demoHome = location.pathname === '/' || location.pathname === '/sp';
  const [demoOpen, setDemoOpen] = useState(false);
  const home = state.persona === 'provider' ? '/sp' : '/';
  const subtitle = !demo
    ? address || name || 'Your home'
    : state.persona === 'provider'
      ? provider?.name
      : `${alex.neighborhood} · Apt 4B`;

  const choose = (persona: Persona, spId?: string) => {
    setPersona(persona, spId);
    setPersonaOpen(false);
    navigate(persona === 'provider' ? '/sp' : '/');
  };

  const badgeFor = (to: string) => {
    if (to === '/messages' && unreadInbox > 0) return unreadInbox;
    if ((to === '/house' || to === '/knowledge') && pendingKb > 0) return pendingKb;
    return 0;
  };

  return (
    <div className={state.persona === 'provider' ? 'app app-provider' : 'app app-customer'}>
      {__PREVIEW_ID__ ? <div className="preview-banner">PREVIEW – ticket {__PREVIEW_ID__}</div> : null}
      {demo ? (
        <div className="demo-banner desktop-only">
          Demo · sample apartment.{' '}
          <button
            type="button"
            onClick={() => {
              leaveDemo();
              navigate(name ? MY_HOME_PATH : '/');
            }}
          >
            {name ? 'Back to my home' : 'Leave the demo'}
          </button>
        </div>
      ) : null}
      <aside className="sidebar">
        <Link to={home} className="brand">
          <Logo />
          <span>
            <span className="brand-name">Homebook</span>
            <span className="brand-sub">{subtitle}</span>
          </span>
        </Link>
        <nav className="side-scroll" aria-label="Primary">
          {nav.map((item) => {
            const Icon = ICONS[item.icon];
            const badge = badgeFor(item.to);
            return (
              <NavLink key={item.to} to={item.to} end={item.end} aria-label={item.label} className={({ isActive }) => sideClass(isActive, item.to, location.pathname, state.persona)}>
                <Icon size={18} strokeWidth={2} aria-hidden />
                {item.label}
                {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
              </NavLink>
            );
          })}
          {state.persona === 'customer' ? (
            <>
              <div className="side-label">{demo ? 'House file' : 'Your home'}</div>
              <NavLink to="/settings" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                <Settings size={18} strokeWidth={2} aria-hidden />
                Settings
              </NavLink>
              <button type="button" className="side-link" onClick={() => openAppFeedback()}>
                <MessageSquare size={18} strokeWidth={2} aria-hidden />
                Feedback
              </button>
              {!demo ? (
                <NavLink to="/join-requests" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                  Address requests
                </NavLink>
              ) : null}
              {demo ? (
                <>
                  <NavLink to="/packet/dog_walker" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                    Dog walker packet
                  </NavLink>
                  <NavLink to="/packet/cleaner" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                    Cleaner packet
                  </NavLink>
                  <NavLink to="/packet/piano_teacher" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                    Piano packet
                  </NavLink>
                </>
              ) : null}
              {demo ? (
                <>
                  <button type="button" className="side-link" onClick={() => setPersonaOpen(true)}>
                    Switch persona
                  </button>
                  <button type="button" className="side-link" onClick={() => setResetOpen(true)}>
                    Reset demo data
                  </button>
                </>
              ) : null}
            </>
          ) : (
            <>
              <div className="side-label">Before the job</div>
              <NavLink to={demo ? '/sp/clients/client-alex' : `/sp/clients/${HOME_CLIENT_ID}`} className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                {packetLinkLabel(demo, name)}
              </NavLink>
              <NavLink to="/settings" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Settings
              </NavLink>
              <button type="button" className="side-link" onClick={() => openAppFeedback()}>
                <MessageSquare size={18} strokeWidth={2} aria-hidden />
                Feedback
              </button>
              {demo ? (
                <>
                  <button type="button" className="side-link" onClick={() => setPersonaOpen(true)}>
                    Switch persona
                  </button>
                  <button type="button" className="side-link" onClick={() => setResetOpen(true)}>
                    Reset demo data
                  </button>
                </>
              ) : null}
            </>
          )}
        </nav>
      </aside>
      <div className="shell-main">
        <header className="topbar desktop-only">
          <Link to={home} className="brand">
            <Logo />
            <span className="brand-name">Homebook</span>
          </Link>
          <form
            className="search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const q = String(data.get('q') ?? '');
              navigate(`/search?q=${encodeURIComponent(q)}`);
            }}
          >
            <input name="q" placeholder="Search notes and messages" aria-label="Search notes and messages" />
          </form>
          <div className="tools">
            <button type="button" className="btn btn-small btn-ghost feedback-open desktop-only" onClick={() => openAppFeedback()}>
              Feedback
            </button>
            <Link to="/notifications" className="icon-btn" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
              <span aria-hidden>🔔</span>
              {unread > 0 ? <span className="badge">{unread}</span> : null}
            </Link>
            <Link to="/settings" className="icon-btn" aria-label="Settings">
              <Settings size={18} strokeWidth={2} />
            </Link>
            {!demo ? (
              <span className="persona-pill desktop-only" data-testid="sync-pill">
                {syncLabel}
              </span>
            ) : (
              <span className="persona-pill desktop-only">
                {state.persona === 'customer' ? 'Alex · Customer' : `${provider?.name.split(' ')[0]} · ${provider ? kindLabel(provider.kind) : 'Provider'}`}
              </span>
            )}
          </div>
        </header>
        <main className="main">
          <Suspense fallback={<div className="skeleton" aria-busy="true" aria-label="Loading" />}>
            <Outlet />
          </Suspense>
        </main>
        <AppFeedback />
      </div>
      {demo && demoHome ? (
        <div className="demo-chip-row phone-only">
          <button type="button" className="demo-chip" onClick={() => setDemoOpen(true)}>
            Demo
          </button>
        </div>
      ) : null}
      {phoneTabs ? (
        <nav className="bottom-nav" aria-label="Primary">
          {nav.map((item) => {
            const Icon = ICONS[item.icon];
            const badge = badgeFor(item.to);
            return (
              <NavLink key={item.to} to={item.to} end={item.end} aria-label={item.label} className={({ isActive }) => `bn-link${navOn(isActive, item.to, location.pathname, state.persona) ? ' active' : ''}`}>
                <span className="bn-icon">
                  <Icon size={22} strokeWidth={2} aria-hidden />
                  {badge > 0 ? <span className="nav-badge">{badge}</span> : null}
                </span>
                {item.label}
              </NavLink>
            );
          })}
        </nav>
      ) : null}
      {demo && demoOpen ? (
        <Modal title="Demo" onClose={() => setDemoOpen(false)}>
          <h2>Demo controls</h2>
          <div className="stack">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setDemoOpen(false);
                leaveDemo();
                navigate(name ? MY_HOME_PATH : '/');
              }}
            >
              {name ? 'Back to my home' : 'Leave the demo'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => { setDemoOpen(false); setPersonaOpen(true); }}>
              Switch persona
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => { setDemoOpen(false); setResetOpen(true); }}>
              Reset demo data
            </button>
            <button type="button" className="btn" onClick={() => { setDemoOpen(false); navigate('/feedback'); }}>
              Feedback
            </button>
          </div>
        </Modal>
      ) : null}
      {demo && personaOpen ? (
        <Modal title="Switch persona" onClose={() => setPersonaOpen(false)}>
          <p className="kicker">Switch persona</p>
          <h2>Who are you viewing as?</h2>
          <div className="stack">
            <button type="button" className="card person" onClick={() => choose('customer')}>
              <Avatar name={alex.name} color="#1f4d3c" />
              <span>
                <strong>{alex.name}</strong>
                <span className="muted" style={{ display: 'block' }}>
                  Customer · {alex.address}
                </span>
              </span>
              {state.persona === 'customer' ? <span className="chip">Current</span> : null}
            </button>
            {state.providers.filter((person) => !person.removedAt).map((person) => (
              <button type="button" className="card person" key={person.id} onClick={() => choose('provider', person.id)}>
                <Avatar name={person.name} color={person.color} />
                <span>
                  <strong>{person.name}</strong>
                  <span className="muted" style={{ display: 'block' }}>
                    {kindLabel(person.kind)}
                    {person.active ? '' : ' · past'}
                  </span>
                </span>
                {state.persona === 'provider' && state.activeSpId === person.id ? <span className="chip">Current</span> : null}
              </button>
            ))}
          </div>
        </Modal>
      ) : null}
      {demo && resetOpen ? (
        <Modal title="Reset demo data" onClose={() => setResetOpen(false)}>
          <h2>Reset demo data?</h2>
          <p className="muted">
            This clears notes, messages, bookings, and photos you’ve added in this browser and restores Alex’s apartment.
          </p>
          <div className="cluster">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                reset();
                setResetOpen(false);
                navigate('/');
              }}
            >
              Reset demo data
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setResetOpen(false)}>
              Keep my changes
            </button>
          </div>
        </Modal>
      ) : null}
      <FeedbackThanks />
    </div>
  );
}

function showPhoneTabs(path: string, search: string, persona: Persona) {
  if (persona === 'provider') {
    return path === '/sp' || path === '/sp/homes' || path === '/sp/schedule' || path === '/messages' || path === '/sp/payments';
  }
  if (path === '/house') {
    const params = new URLSearchParams(search);
    return !params.get('room') && params.get('tab') !== 'access';
  }
  return path === '/' || path === '/people' || path === '/messages' || path === '/wallet';
}

function sideClass(isActive: boolean, to: string, path: string, persona: Persona) {
  return `side-link${navOn(isActive, to, path, persona) ? ' active' : ''}`;
}

function navOn(isActive: boolean, to: string, path: string, persona: Persona) {
  if (to === '/') return path === '/' || path.startsWith('/schedule') || path.startsWith('/calendar') || (persona === 'customer' && path.startsWith('/visits'));
  if (to === '/schedule') return path.startsWith('/schedule') || path.startsWith('/calendar') || (persona === 'customer' && path.startsWith('/visits'));
  if (to === '/sp' && persona === 'provider') return path === '/sp' || path.startsWith('/visits');
  if (to === '/sp/schedule' && persona === 'provider') return path.startsWith('/sp/schedule');
  if (to === '/people' || to === '/providers') return path.startsWith('/people') || path.startsWith('/providers') || path.startsWith('/book') || path.startsWith('/invite-hub');
  if (to === '/house' || to === '/knowledge') return path.startsWith('/house') || path.startsWith('/knowledge') || path.startsWith('/packet') || path.startsWith('/visibility');
  if (to === '/sp/homes') return path.startsWith('/sp/homes') || path.startsWith('/sp/clients');
  if (to === '/messages') return path.startsWith('/messages');
  if (to === '/wallet' || to === '/sp/payments') return path.startsWith('/wallet') || path.startsWith('/sp/payments') || path.startsWith('/invoice');
  return isActive;
}

function Logo() {
  return (
    <span className="brand-mark" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 32 32">
        <path d="M4 14.5 16 5l12 9.5V27H4Z" fill="currentColor" />
      </svg>
    </span>
  );
}
