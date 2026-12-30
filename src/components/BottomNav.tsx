import { useLayoutEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { syncBottomNavPin } from '../lib/pinBottomNav';
import {
  Building2,
  CalendarDays,
  Home,
  House,
  Inbox,
  Users,
  Wallet,
} from 'lucide-react';
import { primaryNav, type NavIcon, type NavItem, type NavPersona } from '../shells/nav';
import type { Persona } from '../lib/types';

const ICONS: Record<NavIcon, typeof Home> = {
  today: Home,
  inbox: Inbox,
  house: House,
  schedule: CalendarDays,
  people: Users,
  homes: Building2,
  pay: Wallet,
};

export function navOn(isActive: boolean, to: string, path: string, persona: Persona) {
  if (to === '/house' || to === '/knowledge') {
    return (
      (persona === 'customer' && path === '/')
      || path.startsWith('/house')
      || path.startsWith('/knowledge')
      || path.startsWith('/packet')
      || path.startsWith('/visibility')
      || path.startsWith('/emergency')
      || path.startsWith('/vendor-pass')
    );
  }
  if (to === '/schedule') {
    return path.startsWith('/schedule') || path.startsWith('/calendar') || (persona === 'customer' && (path.startsWith('/visits') || path.startsWith('/book')));
  }
  if (to === '/sp' && persona === 'provider') return path === '/sp' || path.startsWith('/visits');
  if (to === '/sp/schedule' && persona === 'provider') return path.startsWith('/sp/schedule');
  if (to === '/people' || to === '/providers') return path.startsWith('/people') || path.startsWith('/providers') || path.startsWith('/invite-hub') || path.startsWith('/invite-person');
  if (to === '/sp/homes') return path.startsWith('/sp/homes') || path.startsWith('/sp/clients');
  if (to === '/messages') return path.startsWith('/messages');
  if (to === '/wallet' || to === '/sp/payments') return path.startsWith('/wallet') || path.startsWith('/sp/payments') || path.startsWith('/invoice');
  return isActive;
}

export function BottomNav({
  persona = 'customer',
  badgeFor,
  signedOut = false,
}: {
  persona?: NavPersona;
  badgeFor?: (to: string) => number;
  signedOut?: boolean;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const nav = primaryNav(persona, 'phone');
  useLayoutEffect(() => {
    syncBottomNavPin();
  }, [persona, signedOut, location.pathname]);

  return (
    <nav className="bottom-nav" aria-label="Primary">
      {nav.map((item) => (
        <BottomNavLink
          key={item.to}
          item={item}
          persona={persona}
          path={location.pathname}
          badge={badgeFor?.(item.to) ?? 0}
          signedOut={signedOut}
          onSignedOut={() => navigate('/?signin=1')}
        />
      ))}
    </nav>
  );
}

function BottomNavLink({
  item,
  persona,
  path,
  badge,
  signedOut,
  onSignedOut,
}: {
  item: NavItem;
  persona: NavPersona;
  path: string;
  badge: number;
  signedOut: boolean;
  onSignedOut: () => void;
}) {
  const Icon = ICONS[item.icon];
  const content = (
    <>
      <span className="bn-icon">
        <Icon size={22} strokeWidth={2} aria-hidden />
        {badge > 0 ? (
          <span className="nav-badge" data-testid={item.to === '/messages' ? 'nav-messages-badge' : undefined}>
            {badge}
          </span>
        ) : null}
      </span>
      {item.label}
    </>
  );

  if (signedOut) {
    return (
      <button type="button" className="bn-link" aria-label={item.label} onClick={onSignedOut}>
        {content}
      </button>
    );
  }

  return (
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={item.label}
      className={({ isActive }) => `bn-link${navOn(isActive, item.to, path, persona) ? ' active' : ''}`}
    >
      {content}
    </NavLink>
  );
}
