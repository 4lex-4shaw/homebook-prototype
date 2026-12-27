// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Vendor passes are cached in localStorage and merged with the live list. Native app should treat the server pass list as authoritative.
export const VENDOR_PASS_KEY = 'homebook.vendorPasses.v1';

export interface VendorPassNote {
  id: string;
  title: string;
  body: string;
  photo?: string;
}

export interface VendorPass {
  token: string;
  id?: string;
  homeName: string;
  vendorName: string;
  purpose: string;
  startsAt: string;
  endsAt: string;
  revokedAt?: string;
  entryNotes: VendorPassNote[];
  taskNote: VendorPassNote | null;
}

export type VendorPassView =
  | { status: 'active'; pass: PublicVendorPass }
  | { status: 'expired'; reason: 'expired' | 'revoked' | 'missing' | 'early' };

export interface PublicVendorPass {
  homeName: string;
  vendorName: string;
  purpose: string;
  startsAt: string;
  endsAt: string;
  entryNotes: VendorPassNote[];
  taskNote: VendorPassNote | null;
}

export function passUrl(token: string, origin = typeof window === 'undefined' ? 'https://4lex-4shaw.github.io/homebook-prototype/' : `${window.location.origin}${window.location.pathname}`): string {
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  return `${base}#/pass/${token}`;
}

export function passWindowProblem(startsAt: string, endsAt: string): string | null {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 'Choose a start and end time.';
  if (end <= start) return 'The end time needs to be after the start.';
  return null;
}

export function publicPassView(pass: VendorPass | null, now = Date.now()): VendorPassView {
  if (!pass) return { status: 'expired', reason: 'missing' };
  if (pass.revokedAt) return { status: 'expired', reason: 'revoked' };
  if (now < Date.parse(pass.startsAt)) return { status: 'expired', reason: 'early' };
  if (now > Date.parse(pass.endsAt)) return { status: 'expired', reason: 'expired' };
  return {
    status: 'active',
    pass: {
      homeName: pass.homeName,
      vendorName: pass.vendorName,
      purpose: pass.purpose,
      startsAt: pass.startsAt,
      endsAt: pass.endsAt,
      entryNotes: pass.entryNotes.map((note) => ({ id: note.id, title: note.title, body: note.body, photo: note.photo })),
      taskNote: pass.taskNote ? { id: pass.taskNote.id, title: pass.taskNote.title, body: pass.taskNote.body, photo: pass.taskNote.photo } : null,
    },
  };
}

export function leakedHomeFields(view: VendorPassView): string[] {
  if (view.status !== 'active') return [];
  const blob = JSON.stringify(view.pass);
  return ['recovery', 'vault', 'wifi password', 'payment', 'other helper'].filter((word) => blob.toLowerCase().includes(word));
}

export function readVendorPasses(storage: Pick<Storage, 'getItem'> = localStorage): VendorPass[] {
  try {
    const parsed = JSON.parse(storage.getItem(VENDOR_PASS_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((row): row is VendorPass => Boolean(row && typeof row === 'object' && typeof (row as VendorPass).token === 'string')) : [];
  } catch {
    return [];
  }
}

export function writeVendorPasses(rows: VendorPass[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(VENDOR_PASS_KEY, JSON.stringify(rows));
}

export function saveVendorPass(pass: VendorPass, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): VendorPass {
  const previous = readVendorPasses(storage).find((row) => row.token === pass.token || (pass.id && row.id === pass.id));
  const merged: VendorPass = {
    ...previous,
    ...pass,
    id: pass.id || previous?.id,
    token: pass.token || previous?.token || '',
    revokedAt: Object.prototype.hasOwnProperty.call(pass, 'revokedAt') ? pass.revokedAt : previous?.revokedAt,
  };
  const rows = readVendorPasses(storage).filter((row) => row.token !== merged.token && !(merged.id && row.id === merged.id));
  writeVendorPasses([merged, ...rows], storage);
  return merged;
}

export function mergeListedVendorPasses(listed: VendorPass[], storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): VendorPass[] {
  const local = readVendorPasses(storage);
  const byId = new Map(local.filter((row) => row.id).map((row) => [row.id as string, row]));
  const merged = listed.map((row) => {
    const existing = (row.id && byId.get(row.id)) || local.find((item) => item.token && item.token === row.token);
    return {
      ...existing,
      ...row,
      token: existing?.token || row.token,
      id: row.id || existing?.id,
      revokedAt: row.revokedAt || existing?.revokedAt,
    };
  });
  const leftover = local.filter((row) => !merged.some((item) => (row.id && item.id === row.id) || (row.token && item.token === row.token)));
  const next = [...merged, ...leftover];
  writeVendorPasses(next, storage);
  return next;
}

export function revokeVendorPass(token: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage, now = Date.now()): VendorPass | null {
  const rows = readVendorPasses(storage);
  const current = rows.find((row) => row.token === token) ?? demoPass(token);
  if (!current) return null;
  const next = { ...current, revokedAt: new Date(now).toISOString() };
  writeVendorPasses([next, ...rows.filter((row) => row.token !== token)], storage);
  return next;
}

export function findVendorPass(token: string, storage: Pick<Storage, 'getItem'> = localStorage): VendorPass | null {
  const stored = readVendorPasses(storage).find((row) => row.token === token);
  if (stored) return stored;
  return demoPass(token);
}

export function demoPass(token: string, now = Date.now()): VendorPass | null {
  if (token === 'demo-plumber-active') {
    return {
      token,
      homeName: 'Chelsea apartment',
      vendorName: 'Luis Ortega',
      purpose: 'Kitchen sink',
      startsAt: new Date(now - 60 * 60_000).toISOString(),
      endsAt: new Date(now + 4 * 60 * 60_000).toISOString(),
      entryNotes: [
        { id: 'entry-door', title: 'Street door', body: 'Use the front door on West 22nd. Ring 4B if the buzzer sticks.' },
      ],
      taskNote: { id: 'task-sink', title: 'Kitchen sink', body: 'The leak is under the sink, left side. Towels are in the cabinet.', photo: '/homebook-prototype/images/lockbox.svg' },
    };
  }
  if (token === 'demo-plumber-expired') {
    return {
      token,
      homeName: 'Chelsea apartment',
      vendorName: 'Luis Ortega',
      purpose: 'Kitchen sink',
      startsAt: '2026-12-01T13:00:00.000Z',
      endsAt: '2026-12-01T17:00:00.000Z',
      entryNotes: [
        { id: 'entry-door', title: 'Street door', body: 'Use the front door on West 22nd.' },
      ],
      taskNote: { id: 'task-sink', title: 'Kitchen sink', body: 'The leak is under the sink.' },
    };
  }
  if (token === 'demo-plumber-revoked') {
    return {
      token,
      homeName: 'Chelsea apartment',
      vendorName: 'Luis Ortega',
      purpose: 'Kitchen sink',
      startsAt: new Date(now - 60 * 60_000).toISOString(),
      endsAt: new Date(now + 4 * 60 * 60_000).toISOString(),
      revokedAt: new Date(now - 5 * 60_000).toISOString(),
      entryNotes: [{ id: 'secret', title: 'Should stay hidden', body: 'Door code 1948 and Wi-Fi marigold-22' }],
      taskNote: { id: 'task-sink', title: 'Kitchen sink', body: 'Hidden after revoke.' },
    };
  }
  return null;
}

export function makeVendorPass(input: {
  token: string;
  id?: string;
  homeName: string;
  vendorName: string;
  purpose: string;
  startsAt: string;
  endsAt: string;
  entryNotes: VendorPassNote[];
  taskNote: VendorPassNote | null;
}): VendorPass {
  return {
    token: input.token,
    id: input.id,
    homeName: input.homeName.trim() || 'Home',
    vendorName: input.vendorName.trim() || 'Guest',
    purpose: input.purpose.trim() || 'Visit',
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    entryNotes: input.entryNotes,
    taskNote: input.taskNote,
  };
}
