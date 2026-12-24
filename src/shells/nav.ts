export type ShellName = 'phone' | 'desktop';
export type NavPersona = 'customer' | 'provider';
export type NavIcon = 'today' | 'inbox' | 'house' | 'schedule' | 'people' | 'homes' | 'pay';

export interface NavItem {
  to: string;
  label: string;
  icon: NavIcon;
  end?: boolean;
}

const CUSTOMER: NavItem[] = [
  { to: '/house', label: 'Homebook', icon: 'house' },
  { to: '/schedule', label: 'Schedule', icon: 'schedule' },
  { to: '/people', label: 'People', icon: 'people' },
  { to: '/messages', label: 'Messages', icon: 'inbox' },
  { to: '/wallet', label: 'Wallet', icon: 'pay' },
];

const PROVIDER: NavItem[] = [
  { to: '/sp', label: 'Today', icon: 'today', end: true },
  { to: '/sp/homes', label: 'Homes', icon: 'homes' },
  { to: '/sp/schedule', label: 'Schedule', icon: 'schedule' },
  { to: '/messages', label: 'Messages', icon: 'inbox' },
  { to: '/sp/payments', label: 'Wallet', icon: 'pay' },
];

export function primaryNav(persona: NavPersona, _shell: ShellName): NavItem[] {
  return persona === 'provider' ? PROVIDER : CUSTOMER;
}

export function phoneTabCount(persona: NavPersona): number {
  return primaryNav(persona, 'phone').length;
}
