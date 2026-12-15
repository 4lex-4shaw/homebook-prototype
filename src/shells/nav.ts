export type ShellName = 'phone' | 'desktop';
export type NavPersona = 'customer' | 'provider';

export interface NavItem {
  to: string;
  label: string;
  glyph: string;
  end?: boolean;
}

const CUSTOMER: NavItem[] = [
  { to: '/', label: 'Home', glyph: '⌂', end: true },
  { to: '/knowledge', label: 'House', glyph: '☰' },
  { to: '/calendar', label: 'Schedule', glyph: '▦' },
  { to: '/providers', label: 'People', glyph: '☺' },
];

const PROVIDER: NavItem[] = [
  { to: '/sp', label: 'Today', glyph: '◎', end: true },
  { to: '/sp/schedule', label: 'Week', glyph: '▦' },
  { to: '/messages', label: 'Inbox', glyph: '✉' },
  { to: '/sp/clients', label: 'Homes', glyph: '☺' },
];

/** Phone tabs stay at four. Desktop adds the less frequent destinations in the sidebar, not a second header. */
export function primaryNav(persona: NavPersona, shell: ShellName): NavItem[] {
  const base = persona === 'provider' ? PROVIDER : CUSTOMER;
  if (shell === 'phone' || persona === 'provider') {
    return shell === 'desktop' && persona === 'provider' ? [...base, { to: '/sp/payments', label: 'Pay', glyph: '$' }] : base;
  }
  return base;
}

export function phoneTabCount(persona: NavPersona): number {
  return primaryNav(persona, 'phone').length;
}
