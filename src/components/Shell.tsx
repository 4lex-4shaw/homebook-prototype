import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HOME_CLIENT_ID, alex, providerById } from '../data/load';
import { packetLinkLabel } from '../lib/honest';
import { useHousehold } from '../lib/householdContext';
import { notificationsFor, useStore } from '../lib/store';
import { proposalsWaitingOnHomeowner } from '../lib/kbProposals';
import type { Persona } from '../lib/types';
import { kindLabel } from '../lib/types';
import { AppFeedback } from './AppFeedback';
import { FeedbackThanks } from './FeedbackThanks';
import { InstallApp } from './InstallApp';
import { Avatar, Modal } from './ui';
import { FlowProvider, useOverlayStep } from '../lib/useFlowStep';
import { reviewerStatus } from '../lib/feedbackRemote';
import { primaryNav, type ShellName } from '../shells/nav';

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
  }, [location.pathname]);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [reviewer, setReviewer] = useState(false);
  useEffect(() => {
    let stop = false;
    void reviewerStatus().then((who) => {
      if (!stop) setReviewer(who.reviewer);
    });
    return () => {
      stop = true;
    };
  }, [demo]);
  const [resetOpen, setResetOpen] = useState(false);
  useOverlayStep(personaOpen ? 'switch-persona' : resetOpen ? 'reset-demo' : null);
  const unread = notificationsFor(state).filter((note) => !note.read).length;
  const pendingKb = state.persona === 'customer' ? proposalsWaitingOnHomeowner(state.kbProposals).length : 0;
  const provider = providerById(state.activeSpId);
  const shell = useShellName();
  const nav = primaryNav(state.persona, shell);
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

  return (
    <div className={state.persona === 'provider' ? 'app app-provider' : 'app app-customer'}>
      {__PREVIEW_ID__ ? <div className="preview-banner">PREVIEW – ticket {__PREVIEW_ID__}</div> : null}
      {demo ? (
        <div className="demo-banner">
          Demo · sample apartment.{' '}
          <button
            type="button"
            onClick={() => {
              leaveDemo();
              navigate('/');
            }}
          >
            {name ? 'Back to my home' : 'Leave the demo'}
          </button>
          <button type="button" className="phone-only" onClick={() => setPersonaOpen(true)}>
            Switch persona
          </button>
          <button type="button" className="phone-only" onClick={() => setResetOpen(true)}>
            Reset demo data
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
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => sideClass(isActive, item.to, location.pathname, state.persona)}>
              {item.label}
              {item.to === '/knowledge' && pendingKb > 0 ? <span className="app-feedback-count">{pendingKb}</span> : null}
            </NavLink>
          ))}
          {state.persona === 'customer' ? (
            <>
              <div className="side-label">{demo ? 'House file' : 'Your home'}</div>
              <NavLink to="/backup" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Back up
              </NavLink>
              {!demo ? (
                <NavLink to="/join-requests" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                  Address requests
                </NavLink>
              ) : null}
              <NavLink to="/share" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Share with new provider
              </NavLink>
              <NavLink to="/export" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Export / print
              </NavLink>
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
              <NavLink to="/messages" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Inbox
              </NavLink>
              <NavLink to="/visits" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                Visits
              </NavLink>
              {reviewer && !demo ? (
                <NavLink to="/review" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                  App feedback
                </NavLink>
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
              <InstallApp compact />
            </>
          ) : (
            <>
              <div className="side-label">Before the job</div>
              <NavLink to={demo ? '/sp/clients/client-alex' : `/sp/clients/${HOME_CLIENT_ID}`} className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                {packetLinkLabel(demo, name)}
              </NavLink>
              {reviewer && !demo ? (
                <NavLink to="/review" className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                  App feedback
                </NavLink>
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
          )}
        </nav>
      </aside>
      <div className="shell-main">
        <header className="topbar">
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
            <Link to="/notifications" className="icon-btn" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
              <span aria-hidden>🔔</span>
              {unread > 0 ? <span className="badge">{unread}</span> : null}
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
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <Outlet />
          </Suspense>
        </main>
        <AppFeedback />
      </div>
      <nav className="bottom-nav" aria-label="Primary">
        {nav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `bn-link${navOn(isActive, item.to, location.pathname, state.persona) ? ' active' : ''}`}>
            <span className="glyph" aria-hidden>
              {item.glyph}
            </span>
            {item.label}
            {item.to === '/knowledge' && pendingKb > 0 ? <span className="app-feedback-count">{pendingKb}</span> : null}
          </NavLink>
        ))}
      </nav>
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
            This clears notes, messages, bookings, and photos you’ve added in this browser and restores Alex’s apartment. App feedback tickets are kept.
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

function sideClass(isActive: boolean, to: string, path: string, persona: Persona) {
  return `side-link${navOn(isActive, to, path, persona) ? ' active' : ''}`;
}

function navOn(isActive: boolean, to: string, path: string, persona: Persona) {
  if (to === '/calendar') return path.startsWith('/calendar') || (persona === 'customer' && path.startsWith('/visits'));
  if (to === '/sp' && persona === 'provider') return path === '/sp' || path.startsWith('/visits');
  if (to === '/sp/schedule' && persona === 'provider') return path.startsWith('/sp/schedule');
  if (to === '/providers') return path.startsWith('/providers') || path.startsWith('/book');
  if (to === '/knowledge') return path.startsWith('/knowledge') || path.startsWith('/packet');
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
