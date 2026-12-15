import { describe, expect, it } from 'vitest';
import { CONFIRM_ON_PHONE, desktopPlacements, exportHeader, missingPageCopy, packetSave } from './honest';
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
    if (result.ok) expect(result.notice).toMatch(/this phone/i);
    if (result.ok) expect(result.notice).not.toMatch(/^Packet sent/);
  });
});

describe('confirm handoff', () => {
  it('does not claim the text opened or the visit booked', () => {
    expect(CONFIRM_ON_PHONE).not.toMatch(/text opened/i);
    expect(CONFIRM_ON_PHONE).toMatch(/in Homebook/);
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
