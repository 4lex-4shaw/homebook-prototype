/** Copy and decisions for actions that used to claim a result they did not perform. */

export function missingPageCopy(demo: boolean): { title: string; lede: string } {
  if (demo) {
    return { title: 'That page isn’t in the demo', lede: 'The sample apartment is still here.' };
  }
  return { title: 'That page isn’t in this home', lede: 'Your home is still here.' };
}

export function exportHeader(input: { demo: boolean; name: string; address: string; demoName: string; demoAddress: string }): {
  name: string;
  address: string;
  filename: string;
} {
  if (input.demo) {
    return { name: input.demoName, address: input.demoAddress, filename: 'homebook-alex.json' };
  }
  const name = input.name.trim() || 'Home';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'home';
  return { name, address: input.address.trim(), filename: `homebook-${slug}.json` };
}

export function packetSave(input: { name: string; noteCount: number }): { ok: true; notice: string } | { ok: false; reason: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: 'Name the person first.' };
  if (input.noteCount < 1) return { ok: false, reason: 'There are no notes to save yet.' };
  return { ok: true, notice: `Saved on this phone for ${name}. Nothing was sent.` };
}

export const CONFIRM_ON_PHONE =
  'Waiting for them to confirm in Homebook. Nothing was texted.';

/** Providers in a real home can read the calendar and people. They do not get owner forms that do not save. */
export function canMaintainHome(input: { demo: boolean; persona: string }): boolean {
  return input.demo || input.persona !== 'provider';
}

export function emptyThreadCopy(demo: boolean): string {
  if (demo) return 'No texts yet. Write one below. The sample stays on this phone.';
  return 'No texts yet. Write one below. It is stored for this home when the other person can read it.';
}

export function replyFieldLabel(input: { persona: 'customer' | 'provider'; demo: boolean; homeName: string; providerFirst: string }): string {
  if (input.persona === 'customer') return `Message ${input.providerFirst}`;
  if (input.demo) return 'Reply to Alex';
  const label = input.homeName.replace(/\s+/g, ' ').trim();
  return `Reply to ${label || 'this home'}`;
}

export function packetLinkLabel(demo: boolean, homeName: string): string {
  if (demo) return 'Alex’s packet';
  const label = homeName.replace(/\s+/g, ' ').trim();
  return label ? `${label}’s packet` : 'This home’s packet';
}

export function authLandingHash(next: string | null): string {
  if (next === 'reset') return '#/reset-password';
  if (next === 'invite') return '#/set-password';
  return '#/';
}

/** Keep the invite flag off the address until a password is chosen. */
export function authReturnUrl(input: { pathname: string; search: string; next: string | null }): string {
  const params = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search);
  params.delete('code');
  if (input.next === 'invite') params.delete('next');
  const query = params.toString();
  return `${input.pathname}${query ? `?${query}` : ''}${authLandingHash(input.next)}`;
}

/**
 * Desktop grid: a banner must span both columns. Otherwise it takes column 1,
 * the sidebar takes the content column, and the page drops below the fold.
 */
export function desktopPlacements(hasBanner: boolean): { banner: string | null; sidebar: string; main: string } {
  if (!hasBanner) return { banner: null, sidebar: '1 / 1', main: '1 / 2' };
  return { banner: '1 / 1 / 2 / -1', sidebar: '2 / 1', main: '2 / 2' };
}
