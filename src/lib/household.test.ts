import { describe, expect, it } from 'vitest';
import { emptyHomeState } from '../data/load';
import {
  collectTombstones,
  friendlyHomeError,
  generateHouseholdKey,
  keyOk,
  mergeHousehold,
  recordsFromState,
  recordsNeedPush,
  resolvedHomePhone,
  stampState,
} from './household';
import { overlapProblem } from './schedule';
import type { KbItem, Provider } from './types';

describe('household keys and sync', () => {
  it('keeps a phone that an older backup response does not mention', () => {
    expect(resolvedHomePhone({ name: 'Riverside' }, '917-555-0100')).toBe('917-555-0100');
    expect(resolvedHomePhone({ phone: null }, '917-555-0100')).toBe('');
    expect(resolvedHomePhone({ phone: ' 212-555-0199 ' })).toBe('212-555-0199');
    expect(friendlyHomeError('invalid phone')).toMatch(/7 to 15/);
    expect(friendlyHomeError('address_owned')).toBe('Someone already manages this address.');
    expect(friendlyHomeError('home_claimed')).toBe('This home now belongs to an account. Sign in to that account or request to join.');
  });

  it('generates a 128-bit recovery key', () => {
    const key = generateHouseholdKey();
    expect(keyOk(key)).toBe(true);
    expect(key.length).toBe(22);
    expect(generateHouseholdKey()).not.toBe(key);
  });

  it('keeps the newer record and preserves a photo that never leaves the phone', () => {
    const local = emptyHomeState();
    const note: KbItem = {
      id: 'kb-door',
      title: 'Old title',
      body: 'Old',
      category: 'general',
      audienceMode: 'auto',
      audience: ['all'],
      images: [{ id: 'img-1', src: 'data:image/jpeg;base64,local', caption: 'Lock' }],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    };
    local.items = [note];
    const remoteNewer = mergeHousehold(local, [
      {
        kind: 'note',
        id: 'kb-door',
        updated_at: '2026-02-01T00:00:00.000Z',
        deleted_at: null,
        payload: { ...note, title: 'New title', body: 'New', images: [{ id: 'img-1', src: '', caption: 'Lock' }] },
      },
    ]);
    expect(remoteNewer.items[0]?.title).toBe('New title');
    expect(remoteNewer.items[0]?.images[0]?.src).toBe('data:image/jpeg;base64,local');

    const localNewer = mergeHousehold(
      { ...local, items: [{ ...note, title: 'Phone title', updatedAt: '2026-03-01T00:00:00.000Z' }] },
      [
        {
          kind: 'note',
          id: 'kb-door',
          updated_at: '2026-02-01T00:00:00.000Z',
          deleted_at: null,
          payload: { ...note, title: 'Server title' },
        },
      ],
    );
    expect(localNewer.items[0]?.title).toBe('Phone title');
  });

  it('does not let another household’s record appear, and a newer delete wins', () => {
    const local = emptyHomeState();
    local.providers = [provider('sp-mine', 'Mine', '2026-01-01T00:00:00.000Z')];
    const merged = mergeHousehold(local, [
      {
        kind: 'provider',
        id: 'sp-other',
        updated_at: '2026-01-02T00:00:00.000Z',
        deleted_at: null,
        payload: { ...provider('sp-other', 'Other', '2026-01-02T00:00:00.000Z') },
      },
      {
        kind: 'provider',
        id: 'sp-mine',
        updated_at: '2026-02-01T00:00:00.000Z',
        deleted_at: '2026-02-01T00:00:00.000Z',
        payload: {},
      },
    ]);
    expect(merged.providers.map((row) => row.id)).toEqual(['sp-other']);
  });

  it('stamps an edit and records a delete for the backup', () => {
    const prev = emptyHomeState();
    prev.providers = [provider('sp-a', 'Ada', '2026-01-01T00:00:00.000Z')];
    const next = emptyHomeState();
    next.providers = [{ ...prev.providers[0], name: 'Ada Stone' }];
    const stamped = stampState(prev, next, '2026-04-01T00:00:00.000Z');
    expect(stamped.providers[0]?.updatedAt).toBe('2026-04-01T00:00:00.000Z');
    const removed = stampState(stamped, { ...stamped, providers: [] }, '2026-04-02T00:00:00.000Z');
    expect(collectTombstones(stamped, removed, '2026-04-02T00:00:00.000Z')).toEqual([
      { kind: 'provider', id: 'sp-a', updatedAt: '2026-04-02T00:00:00.000Z' },
    ]);
    const packed = recordsFromState(stamped, [], '2026-04-01T00:00:00.000Z');
    expect(packed.records[0]?.payload).toMatchObject({ name: 'Ada Stone' });
    expect(packed.skippedLarge).toBe(false);
  });

  it('flags only overlapping times when there is no demo map', () => {
    expect(overlapProblem([], '2026-05-01T09:00:00.000Z', '2026-05-01T10:00:00.000Z')).toBeNull();
    expect(
      overlapProblem(
        [
          {
            id: 'visit-1',
            spId: 'sp-a',
            clientId: 'self',
            start: '2026-05-01T09:00:00.000Z',
            end: '2026-05-01T10:00:00.000Z',
            status: 'scheduled',
            paymentStatus: 'unpaid',
            amount: 0,
          },
        ],
        '2026-05-01T09:30:00.000Z',
        '2026-05-01T11:00:00.000Z',
      ),
    ).toMatch(/overlaps/);
  });

  it('does not put a door code in the backup, and keeps the local wording', () => {
    const local = emptyHomeState();
    const note: KbItem = {
      id: 'kb-code',
      title: 'Street door code',
      body: 'The code is 1948#.',
      category: 'apartment_access',
      audienceMode: 'auto',
      audience: ['all'],
      images: [],
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
    };
    local.items = [note];
    const packed = recordsFromState(local, [], '2026-04-01T00:00:00.000Z');
    expect(JSON.stringify(packed.records)).not.toContain('1948');
    expect(packed.records[0]?.payload).toMatchObject({ deviceOnly: true, body: '' });
    const merged = mergeHousehold(
      local,
      [{ kind: 'note', id: 'kb-code', payload: { ...note, body: '', deviceOnly: true }, updated_at: '2026-04-02T00:00:00.000Z', deleted_at: null }],
    );
    expect(merged.items[0]?.body).toBe('The code is 1948#.');
  });

  it('keeps door secrets off the backup in every category, including titles and captions', () => {
    const cases = [
      { category: 'apartment_access' as const, title: 'Front door 7391#', body: 'Press the buzzer', caption: '' },
      { category: 'apartment_access' as const, title: 'Keypad', body: 'see title', caption: 'keypad code 9911' },
      { category: 'apartment_access' as const, title: 'Front door', body: 'Enter 4821 then press #', caption: '' },
      { category: 'apartment_access' as const, title: 'Alarm', body: 'Alarm PIN is 2580', caption: '' },
      { category: 'general' as const, title: 'Gate info', body: 'The gate keypad code is 5826', caption: '' },
      { category: 'emergency' as const, title: 'Alarm', body: 'Alarm code 1357', caption: '' },
      { category: 'general' as const, title: 'Side gate', body: 'Combination 12-34-56', caption: '' },
      { category: 'general' as const, title: 'Gate', body: 'doorcode 4729', caption: '' },
    ];
    for (const sample of cases) {
      const local = emptyHomeState();
      local.items = [{
        id: 'kb-code',
        title: sample.title,
        body: sample.body,
        category: sample.category,
        audienceMode: 'auto',
        audience: ['all'],
        images: sample.caption ? [{ id: 'img', src: 'data:x', caption: sample.caption }] : [],
        createdAt: '2026-04-01T00:00:00.000Z',
      }];
      const packed = JSON.stringify(recordsFromState(local, [], '2026-04-01T00:00:00.000Z'));
      expect(packed).not.toContain('7391');
      expect(packed).not.toContain('9911');
      expect(packed).not.toContain('4821');
      expect(packed).not.toContain('2580');
      expect(packed).not.toContain('5826');
      expect(packed).not.toContain('1357');
      expect(packed).not.toContain('12-34-56');
      expect(packed).not.toContain('4729');
      expect(packed).toContain('"deviceOnly":true');
    }
    const pets = emptyHomeState();
    pets.items = [{
      id: 'kb-pet',
      title: 'Feeding',
      body: 'Feed the dog after the walk.',
      category: 'pets',
      audienceMode: 'auto',
      audience: ['dog_walker'],
      images: [],
      createdAt: '2026-04-01T00:00:00.000Z',
    }];
    const petPacked = recordsFromState(pets, [], '2026-04-01T00:00:00.000Z');
    expect(petPacked.records[0]?.payload).toMatchObject({ body: 'Feed the dog after the walk.' });
    expect(JSON.stringify(petPacked)).not.toContain('deviceOnly');
  });

  it('keeps gate codes, spoken codes, passwords, and spare-key notes on the device', () => {
    const secrets = [
      'Front door 4821 then turn left.',
      'Alarm 4 8 2 1 then wait for the beep.',
      'Network HomeNet, password Sunflower2024',
      'Spare key is under the blue flowerpot by the back door.',
      'Garage opener 7395, hold for two seconds.',
      'Alarm code is seven three nine five.',
    ];
    for (const body of secrets) {
      const local = emptyHomeState();
      local.items = [{
        id: 'kb-secret',
        title: 'House note',
        body,
        category: 'general',
        audienceMode: 'auto',
        audience: ['all'],
        images: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      }];
      const packed = recordsFromState(local, [], '2026-04-01T00:00:00.000Z');
      expect(packed.records[0]?.payload).toMatchObject({ deviceOnly: true, body: '' });
      expect(JSON.stringify(packed.records[0]?.payload)).not.toContain(body);
    }
    const ordinary = emptyHomeState();
    ordinary.items = [{
      id: 'kb-door-paint',
      title: 'Paint',
      body: 'The door was painted in 2019.',
      category: 'general',
      audienceMode: 'auto',
      audience: ['all'],
      images: [],
      createdAt: '2026-04-01T00:00:00.000Z',
    }];
    const painted = recordsFromState(ordinary, [], '2026-04-01T00:00:00.000Z');
    expect(painted.records[0]?.payload).toMatchObject({ body: 'The door was painted in 2019.' });
  });

  it('does not push a home that already matches the server', () => {
    const remote = [{
      kind: 'note' as const,
      id: 'kb-1',
      payload: { id: 'kb-1', title: 'Paint', body: 'Blue', updatedAt: '2026-04-01T00:00:00.000Z' },
      updated_at: '2026-04-01T00:00:00.000Z',
      deleted_at: null,
    }];
    const same = [{ ...remote[0], payload: { body: 'Blue', title: 'Paint', id: 'kb-1', updatedAt: '2026-04-02T00:00:00.000Z' } }];
    expect(recordsNeedPush(same, remote)).toBe(false);
    expect(recordsNeedPush([{ ...remote[0], payload: { ...remote[0].payload, body: 'Green' } }], remote)).toBe(true);
    expect(recordsNeedPush([{ ...remote[0], deleted_at: '2026-04-03T00:00:00.000Z' }], remote)).toBe(true);
    expect(recordsNeedPush([{ ...remote[0], id: 'kb-new' }], remote)).toBe(true);
  });

  it('keeps the persona that opened the home', () => {
    const local = emptyHomeState();
    local.persona = 'provider';
    const merged = mergeHousehold(local, []);
    expect(merged.persona).toBe('provider');
  });
});

function provider(id: string, name: string, updatedAt: string): Provider {
  return {
    id,
    name,
    kind: 'cleaner',
    service: 'Cleaner',
    bio: '',
    rate: 0,
    durationMin: 60,
    venmo: '',
    zelle: '',
    phone: '',
    active: true,
    bookable: true,
    color: '#1f4d3c',
    slotTemplates: [],
    updatedAt,
  };
}
