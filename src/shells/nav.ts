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
  { to: '/', label: 'Today', icon: 'today', end: true },
  { to: '/messages', label: 'Inbox', icon: 'inbox' },
  { to: '/house', label: 'My home', icon: 'house' },
  { to: '/schedule', label: 'Schedule', icon: 'schedule' },
  { to: '/people', label: 'People', icon: 'people' },
];

const PROVIDER: NavItem[] = [
  { to: '/sp', label: 'Today', icon: 'today', end: true },
  { to: '/messages', label: 'Inbox', icon: 'inbox' },
  { to: '/sp/homes', label: 'Homes', icon: 'homes' },
  { to: '/sp/schedule', label: 'Schedule', icon: 'schedule' },
  { to: '/sp/payments', label: 'Pay', icon: 'pay' },
];

export function primaryNav(persona: NavPersona, _shell: ShellName): NavItem[] {
  return persona === 'provider' ? PROVIDER : CUSTOMER;
}

export function phoneTabCount(persona: NavPersona): number {
  return primaryNav(persona, 'phone').length;
}
