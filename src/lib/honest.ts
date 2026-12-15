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
  'This opens Messages on a phone. The visit stays unbooked until they tap the link.';

export const MESSAGE_SAVED_ON_PHONE = 'Saved in this inbox. Texting happens on a phone, not from this page.';

/**
 * Desktop grid: a banner must span both columns. Otherwise it takes column 1,
 * the sidebar takes the content column, and the page drops below the fold.
 */
export function desktopPlacements(hasBanner: boolean): { banner: string | null; sidebar: string; main: string } {
  if (!hasBanner) return { banner: null, sidebar: '1 / 1', main: '1 / 2' };
  return { banner: '1 / 1 / 2 / -1', sidebar: '2 / 1', main: '2 / 2' };
}
