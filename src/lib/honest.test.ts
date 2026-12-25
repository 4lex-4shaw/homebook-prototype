import { describe, expect, it } from 'vitest';
import { CONFIRM_ON_PHONE, activeHomeName, authLandingHash, authReturnUrl, canMaintainHome, desktopPlacements, emptyThreadCopy, exportHeader, missingPageCopy, packetLinkLabel, packetSave, removeProviderFromHomeLabel, replyFieldLabel } from './honest';
import { messagePath } from './inbox';

describe('message links', () => {
  it('keeps the sp- prefix that the store uses for a new provider', () => {
    const id = 'sp-rincleaner-mxorrh0u';
    expect(messagePath(id, [{ id: `thread-${id}`, spId: id }])).toBe(`/messages/thread-${id}`);
    expect(messagePath(id, [{ id: `thread-${id}`, spId: id }])).not.toContain('/messages/thread-rincleaner');
  });

  it('still opens the seeded thread ids', () => {
    expect(messagePath('sp-maria', [{ id: 'thread-maria', spId: 'sp-maria' }])).toBe('/messages/thread-maria');
  });

  it('points at the thread that will be created when none exists yet', () => {
    expect(messagePath('sp-ada', [])).toBe('/messages/thread-sp-ada');
  });
});

describe('missing pages', () => {
  it('does not call a real home the demo', () => {
    expect(missingPageCopy(false).title).toBe('That page isn’t in this home');
    expect(missingPageCopy(true).title).toBe('That page isn’t in the demo');
  });
});

describe('export', () => {
  it('exports the open home, not the demo apartment', () => {
    const file = exportHeader({
      demo: false,
      name: 'Audit House',
      address: '100 Test Street, New York, NY 10011',
      demoName: 'Alex Chen',
      demoAddress: '412 West 22nd Street, Apt 4B',
    });
    expect(file.name).toBe('Audit House');
    expect(file.address).not.toContain('Alex');
    expect(file.filename).toBe('homebook-audit-house.json');
  });

  it('keeps the demo file named for Alex', () => {
    const file = exportHeader({
      demo: true,
      name: 'Audit House',
      address: '100 Test Street',
      demoName: 'Alex Chen',
      demoAddress: '412 West 22nd Street, Apt 4B, New York, NY 10011',
    });
    expect(file.name).toBe('Alex Chen');
    expect(file.filename).toBe('homebook-alex.json');
  });
});

describe('packet save', () => {
  it('refuses an empty packet and does not claim a send', () => {
    expect(packetSave({ name: 'Casey Nguyen', noteCount: 0 })).toEqual({
      ok: false,
      reason: 'There are no notes to save yet.',
    });
  });

  it('says the copy stayed on this phone', () => {
    const result = packetSave({ name: 'Rin', noteCount: 2 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.notice).toMatch(/Packet ready/);
    if (result.ok) expect(result.notice).not.toMatch(/^Packet sent/);
  });
});

describe('confirm handoff', () => {
  it('does not claim the text opened or the visit booked', () => {
    expect(CONFIRM_ON_PHONE).not.toMatch(/text opened/i);
    expect(CONFIRM_ON_PHONE).toMatch(/in Homebook/);
  });
});

describe('thread and invite copy', () => {
  it('does not say a real message only stays in this inbox', () => {
    expect(emptyThreadCopy(false)).not.toMatch(/stays in this inbox/);
    expect(emptyThreadCopy(false)).toMatch(/Write one below/);
    expect(emptyThreadCopy(true)).toMatch(/Write one below/);
  });

  it('uses the home name when a provider replies outside the demo', () => {
    expect(replyFieldLabel({ persona: 'provider', demo: false, homeName: 'Riverside', providerFirst: 'Ana' })).toBe('Reply to Riverside');
    expect(replyFieldLabel({ persona: 'provider', demo: true, homeName: 'Riverside', providerFirst: 'Ana' })).toBe('Reply to Alex');
    expect(replyFieldLabel({ persona: 'customer', demo: false, homeName: 'Riverside', providerFirst: 'Ana' })).toBe('Message Ana');
    expect(packetLinkLabel(false, 'Riverside')).toBe('Riverside’s packet');
    expect(packetLinkLabel(true, 'Riverside')).toBe('Alex’s packet');
  });

  it('names the signed-in home on provider remove copy, never the demo apartment', () => {
    expect(activeHomeName({ demo: false, name: '130 Fulton St 6A' })).toBe('130 Fulton St 6A');
    expect(activeHomeName({ demo: false, name: '', metaName: '130 Fulton St 6A' })).toBe('130 Fulton St 6A');
    expect(activeHomeName({ demo: false, name: '' })).toBe('this home');
    expect(activeHomeName({ demo: true, name: '130 Fulton St 6A' })).toBe('Chelsea Apt 4B');
    expect(removeProviderFromHomeLabel('Ana Ruiz', activeHomeName({ demo: false, name: '130 Fulton St 6A' }))).toBe('Remove Ana from 130 Fulton St 6A');
    expect(removeProviderFromHomeLabel('Ana Ruiz', activeHomeName({ demo: false, name: '130 Fulton St 6A' }))).not.toContain('Chelsea');
  });

  it('sends an invite link to the passwordless helper page', () => {
    expect(authLandingHash('invite')).toBe('#/invite');
    expect(authLandingHash('reset')).toBe('#/reset-password');
    expect(authReturnUrl({ pathname: '/homebook-prototype/', search: '?next=invite&code=abc', next: 'invite' })).toBe('/homebook-prototype/#/invite');
  });
});

describe('provider home controls', () => {
  it('keeps owner forms off a provider in a real home', () => {
    expect(canMaintainHome({ demo: false, persona: 'provider' })).toBe(false);
    expect(canMaintainHome({ demo: false, persona: 'customer' })).toBe(true);
    expect(canMaintainHome({ demo: true, persona: 'provider' })).toBe(true);
  });
});

describe('desktop grid', () => {
  it('puts the page beside the sidebar when a banner is present', () => {
    const placed = desktopPlacements(true);
    expect(placed.banner).toBe('1 / 1 / 2 / -1');
    expect(placed.sidebar).toBe('2 / 1');
    expect(placed.main).toBe('2 / 2');
    expect(placed.main).not.toBe('2 / 1');
  });

  it('puts the page in column 2 when there is no banner', () => {
    expect(desktopPlacements(false).main).toBe('1 / 2');
  });
});
