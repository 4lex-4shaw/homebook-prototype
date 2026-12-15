import { cleanPhone } from './providers';
import type { Appointment, KbItem, Provider, State, Visit } from './types';

export type RecordKind = 'provider' | 'note' | 'visit' | 'appointment';

export interface RemoteRecord {
  kind: RecordKind;
  id: string;
  payload: Record<string, unknown>;
  updated_at: string;
  deleted_at: string | null;
}

export interface Tombstone {
  kind: RecordKind;
  id: string;
  updatedAt: string;
}

export interface HomeProfile {
  id: string;
  name: string;
  address: string;
  /** Absent on a server that has not added the column yet. Null means cleared. */
  phone?: string | null;
  updated_at: string;
}

/** Keep a local phone when the backup response has no phone key. Null clears it. */
export function resolvedHomePhone(home: object, fallback = ''): string {
  if (!Object.prototype.hasOwnProperty.call(home, 'phone')) return cleanPhone(fallback);
  const value = (home as { phone?: unknown }).phone;
  return typeof value === 'string' ? cleanPhone(value) : '';
}

export const RECORD_BYTE_CAP = 48_000;

const KEY_RE = /^[A-Za-z0-9_-]{22,64}$/;

let residentLabel = 'Alex';

export function setResidentLabel(name: string) {
  residentLabel = name.trim() || 'Alex';
}

export function residentLabelNow(): string {
  return residentLabel;
}

export function generateHouseholdKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, '');
}

export function keyOk(value: string): boolean {
  return KEY_RE.test(value);
}

export function formatKey(key: string): string {
  return key.replace(/(.{4})/g, '$1 ').trim();
}

export function recoveryLink(key: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${window.location.origin}${base}#/recover/${key}`;
}

export function friendlyHomeError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('home not found')) return 'That recovery code doesn’t match a home.';
  if (text.includes('invalid household key')) return 'That recovery code doesn’t look right.';
  if (text.includes('too many requests')) return 'Too many attempts. Wait a bit and try again.';
  if (text.includes('limit') || text.includes('too large') || text.includes('storage is full')) {
    return 'This home reached the free storage limit.';
  }
  if (text.includes('name or address')) return 'Add a name or an address.';
  if (text.includes('invalid phone')) return 'That phone number doesn’t look right. Use 7 to 15 digits.';
  return 'Could not reach the backup. The copy on this phone is still here.';
}

export function payloadBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

interface Stampable {
  id: string;
  updatedAt?: string;
}

function withoutStamp<T extends Stampable>(row: T): Omit<T, 'updatedAt'> {
  const { updatedAt: _ignored, ...rest } = row;
  return rest;
}

export function stampList<T extends Stampable>(prev: T[], next: T[], now: string): T[] {
  const before = new Map(prev.map((row) => [row.id, row]));
  return next.map((row) => {
    const old = before.get(row.id);
    if (!old) return { ...row, updatedAt: row.updatedAt ?? now };
    if (JSON.stringify(withoutStamp(old)) === JSON.stringify(withoutStamp(row))) {
      return { ...row, updatedAt: old.updatedAt ?? row.updatedAt ?? now };
    }
    return { ...row, updatedAt: now };
  });
}

export function stampState(prev: State, next: State, now = new Date().toISOString()): State {
  return {
    ...next,
    providers: stampList(prev.providers, next.providers, now),
    items: stampList(prev.items, next.items, now),
    visits: stampList(prev.visits, next.visits, now),
    appointments: stampList(prev.appointments, next.appointments, now),
  };
}

export function collectTombstones(prev: State, next: State, now: string): Tombstone[] {
  const out: Tombstone[] = [];
  const take = (kind: RecordKind, before: { id: string }[], after: { id: string }[]) => {
    const ids = new Set(after.map((row) => row.id));
    for (const row of before) {
      if (!ids.has(row.id)) out.push({ kind, id: row.id, updatedAt: now });
    }
  };
  take('provider', prev.providers, next.providers);
  take('note', prev.items, next.items);
  take('visit', prev.visits, next.visits);
  take('appointment', prev.appointments, next.appointments);
  return out;
}

/** Door codes stay on this device. The backup keeps the title so the other phone knows a note exists. */
export function isDoorCode(item: Pick<KbItem, 'category' | 'title' | 'body'>): boolean {
  if (item.category !== 'apartment_access') return false;
  return /\b(code|lockbox|buzzer|keypad|gate code)\b/i.test(`${item.title}\n${item.body}`);
}

function notePayload(item: KbItem): Record<string, unknown> {
  const images = item.images.map((image) => ({ id: image.id, caption: image.caption, src: '' }));
  if (!isDoorCode(item)) return { ...item, images };
  return { ...item, body: '', images, deviceOnly: true };
}

export function recordsFromState(state: State, tombstones: Tombstone[], now: string): { records: RemoteRecord[]; skippedLarge: boolean } {
  const records: RemoteRecord[] = [];
  let skippedLarge = false;
  const push = (kind: RecordKind, row: Stampable, payload: Record<string, unknown>) => {
    const updated_at = row.updatedAt || now;
    const body = { ...payload, id: row.id, updatedAt: updated_at };
    if (payloadBytes(body) > RECORD_BYTE_CAP) {
      skippedLarge = true;
      return;
    }
    records.push({ kind, id: row.id, payload: body, updated_at, deleted_at: null });
  };
  for (const provider of state.providers) push('provider', provider, { ...provider });
  for (const item of state.items) push('note', item, notePayload(item));
  for (const visit of state.visits) push('visit', visit, { ...visit });
  for (const appointment of state.appointments) push('appointment', appointment, { ...appointment });
  for (const tomb of tombstones) {
    records.push({
      kind: tomb.kind,
      id: tomb.id,
      payload: {},
      updated_at: tomb.updatedAt,
      deleted_at: tomb.updatedAt,
    });
  }
  return { records, skippedLarge };
}

export function chunkRecords(records: RemoteRecord[], size = 40): RemoteRecord[][] {
  if (!records.length) return [[]];
  const chunks: RemoteRecord[][] = [];
  for (let index = 0; index < records.length; index += size) chunks.push(records.slice(index, index + size));
  return chunks;
}

function timeOf(value: string | null | undefined): number {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function stitchNote(prev: KbItem | undefined, incoming: KbItem): KbItem {
  const images = Array.isArray(incoming.images) ? incoming.images : [];
  const withImages = {
    ...incoming,
    images: images.map((image) => ({ ...image, src: image.src || prev?.images.find((row) => row.id === image.id)?.src || '' })),
  };
  if (incoming.deviceOnly && prev?.body) return { ...withImages, body: prev.body };
  return withImages;
}

export function mergeHousehold(local: State, remote: RemoteRecord[], tombstones: Tombstone[] = []): State {
  const deletes: RemoteRecord[] = tombstones.map((row) => ({
    kind: row.kind,
    id: row.id,
    payload: {},
    updated_at: row.updatedAt,
    deleted_at: row.updatedAt,
  }));
  const rows = [...remote, ...deletes].sort((a, b) => {
    const delta = timeOf(a.updated_at) - timeOf(b.updated_at);
    if (delta !== 0) return delta;
    return (a.deleted_at ? 1 : 0) - (b.deleted_at ? 1 : 0);
  });
  return {
    ...local,
    persona: 'customer',
    providers: mergeKind(local.providers, rows, 'provider', (_prev, incoming) => incoming),
    items: mergeKind(local.items, rows, 'note', stitchNote),
    visits: mergeKind(local.visits, rows, 'visit', (_prev, incoming) => incoming),
    appointments: mergeKind(local.appointments, rows, 'appointment', (_prev, incoming) => incoming),
  };
}

function mergeKind<T extends Stampable>(
  local: T[],
  remote: RemoteRecord[],
  kind: RecordKind,
  stitch: (prev: T | undefined, incoming: T) => T,
): T[] {
  const map = new Map(local.map((row) => [row.id, row]));
  for (const row of remote) {
    if (row.kind !== kind) continue;
    const current = map.get(row.id);
    const remoteTime = timeOf(row.deleted_at ?? row.updated_at);
    const localTime = timeOf(current?.updatedAt);
    if (row.deleted_at) {
      if (!current || localTime <= remoteTime) map.delete(row.id);
      continue;
    }
    if (!current || localTime <= remoteTime) {
      const incoming = { ...(row.payload as T), id: row.id, updatedAt: row.updated_at };
      map.set(row.id, stitch(current, incoming));
    }
  }
  return [...map.values()];
}

export function homeSignature(state: Pick<State, 'providers' | 'items' | 'visits' | 'appointments'>): string {
  const ids = (rows: Stampable[]) => rows.map((row) => `${row.id}:${row.updatedAt ?? ''}`).sort().join('|');
  return [ids(state.providers), ids(state.items), ids(state.visits), ids(state.appointments)].join('~');
}

export type SyncedRow = Provider | KbItem | Visit | Appointment;
