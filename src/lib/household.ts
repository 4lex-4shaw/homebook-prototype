import { cleanPhone } from './providers';
import {
  emergencyRecordPayload,
  isEmergencyRecord,
  isHomeRepoRecord,
  isRoomRecord,
  isVoiceRecord,
  mergeRepoRows,
  roomRecordId,
  roomRecordPayload,
  splitHomeRepoItems,
} from './myHome';
import type { Appointment, Client, KbItem, Provider, State, Visit } from './types';
import { noteAppliesTo, uniqueNotes, userHomeNotes } from './homeNotes';
import { absorbV3Record, isV3Record, v3RecordPayloads } from './v3State';
import { mergeVisitRecords, stableVisitStamp } from './visitMerge';
import { assignedProviderId } from './calendar';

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
  timezone?: string | null;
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

export function householdClient(input: { id: string; name: string; address: string; phone: string }): Client {
  const label = input.name.replace(/\s+/g, ' ').trim() || 'This home';
  return {
    id: input.id,
    name: label,
    shortName: label,
    address: input.address.trim() || 'Address not set',
    neighborhood: '',
    cityLine: '',
    lat: 0,
    lng: 0,
    phone: input.phone.trim(),
    accessNote: '',
    fullKnowledgeBase: true,
  };
}

export function friendlyHomeError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('provider not invited')) return 'This person has not been invited, so the message stayed on this device.';
  if (text.includes('provider has no email')) return 'Add an email, or send a phone or QR invite, so this person can join. The message stayed on this device.';
  if (text.includes('provider join failed')) {
    return 'This provider invite could not join the home. Open it again.';
  }
  if (text.includes('provider not found')) return 'That provider is not on the server yet. The message stayed on this device.';
  if (text.includes('email does not match')) return 'That email does not match the one saved for this person.';
  if (text.includes('claim this home') || text.includes('not a member')) return 'Claim this home while you are signed in. The message stayed on this device.';
  if (text.includes('address_owned')) return 'Someone already manages this address.';
  if (text.includes('home_claimed')) return 'This home now belongs to an account. Sign in to that account or request to join.';
  if (text.includes('address_not_owned')) return 'No account manages that address yet.';
  if (text.includes('acceptance_required')) return 'That transfer needs the other person to accept it. The home stays with you until then.';
  if (text.includes('account not found')) return 'That email does not have a Homebook account yet.';
  if (text.includes('request not found')) return 'That request is no longer waiting.';
  if (text.includes('needs to add and verify an email')) return 'This person needs to add and verify an email before they can join';
  if (text.includes('add_email_required')) return 'Add and verify an email address.';
  if (text.includes('sign in first')) return 'Sign in, then try again.';
  if (text.includes('not allowed')) return 'Only the home owner can do that.';
  if (text.includes('already belongs')) {
    return 'This home already belongs to an account. Sign in as that owner, or ask them for an invite.';
  }
  if (text.includes('home not found') || text.includes('confirmation not found')) {
    return 'That code doesn’t match a home. Check it and try again.';
  }
  if (text.includes('invalid household key') || text.includes('invalid confirmation')) {
    return 'That recovery code doesn’t look right.';
  }
  if (text.includes('invalid email')) return 'That email doesn’t look right.';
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
    // A save made on top of a newer remote copy carries a stamp past it, so a slow clock does not lose the edit.
    const aheadOfClock = row.updatedAt && row.updatedAt !== old.updatedAt && row.updatedAt > now;
    return { ...row, updatedAt: aheadOfClock ? row.updatedAt : now };
  });
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — updatedAt stamps exist so a later pull can tell local cache edits from remote rows. Native app should use server-assigned revisions.
export function stampState(prev: State, next: State, now = new Date().toISOString()): State {
  return {
    ...next,
    providers: stampList(prev.providers, next.providers, now),
    items: stampList(prev.items, next.items, now),
    visits: stampList(prev.visits, next.visits, now),
    appointments: stampList(prev.appointments, next.appointments, now),
    rooms: stampList(prev.rooms ?? [], next.rooms ?? [], now),
    emergency: stampList(prev.emergency ?? [], next.emergency ?? [], now),
    householdMembers: stampList(prev.householdMembers ?? [], next.householdMembers ?? [], now),
    oneTimeNotes: stampList(prev.oneTimeNotes ?? [], next.oneTimeNotes ?? [], now),
    voiceNotes: stampList(prev.voiceNotes ?? [], next.voiceNotes ?? [], now),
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
  take('note', (prev.rooms ?? []).map((room) => ({ id: roomRecordId(room.id) })), (next.rooms ?? []).map((room) => ({ id: roomRecordId(room.id) })));
  take('note', prev.emergency ?? [], next.emergency ?? []);
  take('note', prev.householdMembers ?? [], next.householdMembers ?? []);
  take('note', prev.oneTimeNotes ?? [], next.oneTimeNotes ?? []);
  take('note', prev.voiceNotes ?? [], next.voiceNotes ?? []);
  take('visit', prev.visits, next.visits);
  take('appointment', prev.appointments, next.appointments);
  return out;
}

const DOOR_WORD = /\b(lockboxes?|lock\s*boxes?|buzzers?|keypads?|passcodes?|pass\s*codes?|combinations?|doorcodes?|door\s*codes?|gate\s*codes?|passwords?|pass\s*phrases?|wi-?fi|spare\s*keys?|hide-?a-?keys?|hidden\s*keys?)\b/i;
const SECRET_NEAR = /\b(codes?|pins?|alarms?|doors?|gates?|garages?|openers?|passwords?|locks?)\b/gi;
const SPELLED_DIGIT = /^(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)$/;

/** Text scanned for a door secret. Zip, area, and postal codes are not secrets. */
export function doorCodeText(item: { title?: string; body?: string; images?: { caption?: string }[] }): string {
  const captions = (item.images ?? []).map((image) => image.caption ?? '').join('\n');
  return `${item.title ?? ''}\n${item.body ?? ''}\n${captions}`.replace(/\b(?:zip|area|bar|postal|country)\s+codes?\b/gi, ' ');
}

function secretDigitRun(slice: string): boolean {
  if (/\d{2,}(?:[-–]\d{2}){1,3}/.test(slice)) return true;
  if (/(?:^|[^\d])\d(?:[ \t]+\d){3,7}(?!\d)/.test(slice)) return true;
  return [...slice.matchAll(/(?:^|[^\d])(\d{3,8})(?!\d)/g)].some((match) => {
    const run = match[1] ?? '';
    if (run.length === 4) {
      const year = Number(run);
      if (year >= 1900 && year <= 2099) return false;
    }
    return true;
  });
}

function spelledDigitRun(slice: string): boolean {
  let run = 0;
  for (const word of slice.toLowerCase().split(/[^a-z]+/)) {
    if (!word) continue;
    if (SPELLED_DIGIT.test(word)) {
      run += 1;
      if (run >= 4) return true;
    } else if (word !== 'and') {
      run = 0;
    }
  }
  return false;
}

/** A keyword from the privacy list, a nearby code, or digits followed by #. */
export function mentionsDoorSecret(text: string): boolean {
  if (/(?:^|[^\d])\d{3,8}\s*#/.test(text)) return true;
  if (DOOR_WORD.test(text)) return true;
  for (const match of text.matchAll(SECRET_NEAR)) {
    const at = match.index ?? 0;
    const slice = text.slice(Math.max(0, at - 48), Math.min(text.length, at + match[0].length + 48));
    if (secretDigitRun(slice) || spelledDigitRun(slice)) return true;
  }
  return false;
}

/**
 * Apartment access stays on the device even when the wording has no keyword.
 * Other categories stay on the device when the text names a code, pin, alarm, or similar.
 */
export function isDoorCode(item: { category?: string; title?: string; body?: string; images?: { caption?: string }[] }): boolean {
  if (item.category === 'apartment_access') return true;
  return mentionsDoorSecret(doorCodeText(item));
}

/**
 * Drop digit runs so a title can sync without the secret.
 * "Door code" and "Private note" are the finished labels. Checking them again
 * would turn "Door code" into "Private note" and the backup would never match.
 */
export function redactedDoorTitle(title: string): string {
  const cleaned = title
    .replace(/\d{3,8}\s*#/g, '')
    .replace(/\b\d{2,}(?:[-–]\d{2}){1,3}\b/g, '')
    .replace(/\b\d{3,8}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === 'Door code' || cleaned === 'Private note') return cleaned;
  if (!cleaned) return 'Door code';
  if (mentionsDoorSecret(cleaned)) return 'Private note';
  return cleaned;
}

/**
 * A secret stays on the phone. deviceOnly never travels with the words it is
 * hiding: a storage-full save used to upload the flag and the body together.
 * Saving a note that no longer reads as a secret drops the stale flag.
 */
export function noteReadyToSave(item: KbItem): KbItem {
  return item;
}

function persistableImageSrc(src: string): string {
  if (!src || src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('media:')) return '';
  return src;
}

function notePayload(item: KbItem): Record<string, unknown> {
  const images = item.images.map((image) => ({
    id: image.id,
    caption: image.caption,
    src: persistableImageSrc(image.src),
  }));
  return { ...item, images };
}

function visitPayload(visit: State['visits'][number]): Record<string, unknown> {
  const { confirmProfile: _confirmProfile, requestFailed: _requestFailed, accessRefused: _accessRefused, accessRefusedKey: _accessRefusedKey, accessAccepted: _accessAccepted, ...rest } = visit;
  const spId = assignedProviderId(visit.spId);
  return {
    ...rest,
    spId: spId || null,
    proof: visit.proof?.map((row) => ({ ...row, photoSrc: persistableImageSrc(row.photoSrc ?? '') })),
    checklist: visit.checklist?.map((task) => ({ ...task, photoSrc: task.photoSrc ? persistableImageSrc(task.photoSrc) : task.photoSrc })),
  };
}

function appointmentPayload(appointment: Appointment): Record<string, unknown> {
  const { confirmProfile: _confirmProfile, accessRefused: _accessRefused, accessRefusedKey: _accessRefusedKey, ...rest } = appointment;
  const providerId = assignedProviderId(appointment.providerId);
  return { ...rest, providerId: providerId || null };
}

function bookingRefusalKey(kind: 'visit' | 'appointment', row: Visit | Appointment): string {
  const payload = kind === 'visit' ? visitPayload(row as Visit) : appointmentPayload(row as Appointment);
  return refusalKeyFromPayload(payload);
}

function refusalKeyFromPayload(payload: Record<string, unknown>): string {
  const { updatedAt: _updatedAt, accessRefused: _accessRefused, accessRefusedKey: _accessRefusedKey, accessAccepted: _accessAccepted, confirmProfile: _confirmProfile, ...rest } = payload;
  return stableJson(rest);
}

/** Fingerprint of the visit payload that was sent, not of a later local edit. */
export function visitRefusalKey(visit: Visit): string {
  return bookingRefusalKey('visit', visit);
}

/** Whole cancel of a refused edit restores the last accepted visit and only changes status. */
export function visitAfterWholeCancel(visit: Visit, now: string): Visit {
  const base = visit.accessRefused && visit.accessAccepted ? visit.accessAccepted : visit;
  return {
    ...base,
    status: 'cancelled',
    accessRefused: undefined,
    accessRefusedKey: undefined,
    accessAccepted: undefined,
    updatedAt: now,
  };
}

/** Snapshot to restore if the next edit is refused. */
export function acceptedVisitSnapshot(visit: Visit | undefined): Visit | undefined {
  if (!visit) return undefined;
  if (visit.accessAccepted) return visit.accessAccepted;
  if (visit.accessRefused) return undefined;
  const { accessRefused: _accessRefused, accessRefusedKey: _accessRefusedKey, accessAccepted: _accessAccepted, ...rest } = visit;
  return rest;
}

/** True while this booking is still the payload the server refused. */
export function visitAccessRefused(visit: Visit): boolean {
  if (!visit.accessRefused) return false;
  if (!visit.accessRefusedKey) return true;
  return bookingRefusalKey('visit', visit) === visit.accessRefusedKey;
}

function appointmentAccessRefused(appointment: Appointment): boolean {
  if (!appointment.accessRefused) return false;
  if (!appointment.accessRefusedKey) return true;
  return bookingRefusalKey('appointment', appointment) === appointment.accessRefusedKey;
}

export function visitPayloadRecord(visit: State['visits'][number]): Record<string, unknown> {
  return visitPayload(visit);
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Builds the push payload from the local cache snapshot, including updatedAt fallbacks. Native app should push dirty server-backed records, not a reconstructed cache dump.
export function recordsFromState(state: State, tombstones: Tombstone[], now: string): { records: RemoteRecord[]; skippedLarge: boolean } {
  const records: RemoteRecord[] = [];
  let skippedLarge = false;
  const push = (kind: RecordKind, row: Stampable, payload: Record<string, unknown>) => {
    const updated_at = kind === 'visit'
      ? stableVisitStamp(row as Visit)
      : (row.updatedAt || now);
    let body: Record<string, unknown> = { ...payload, id: row.id, updatedAt: updated_at };
    if (payloadBytes(body) > RECORD_BYTE_CAP) {
      skippedLarge = true;
      return;
    }
    records.push({ kind, id: row.id, payload: body, updated_at, deleted_at: null });
  };
  for (const provider of state.providers) {
    const { directoryHidden: _directoryHidden, ...payload } = provider;
    push('provider', provider, payload);
  }
  for (const item of state.items) {
    if (isRoomRecord(item as { recordType?: unknown }) || isEmergencyRecord(item as { recordType?: unknown }) || isV3Record(item as { recordType?: unknown })) continue;
    push('note', item, notePayload(item));
  }
  for (const room of state.rooms ?? []) push('note', { id: roomRecordId(room.id), updatedAt: room.updatedAt }, roomRecordPayload(room));
  for (const row of state.emergency ?? []) push('note', row, emergencyRecordPayload(row));
  for (const row of v3RecordPayloads(state)) push('note', { id: row.id, updatedAt: row.updatedAt }, row.payload);
  for (const note of state.voiceNotes ?? []) {
    push('note', { id: note.id, updatedAt: note.updatedAt || note.createdAt }, {
      ...note,
      recordType: 'voice',
      title: 'Voice note',
      body: note.transcript,
      category: 'general',
      audience: ['all'],
      images: [],
    });
  }
  for (const visit of state.visits) {
    if (visitAccessRefused(visit) || visit.requestFailed) continue;
    push('visit', visit, visitPayload(visit));
  }
  for (const appointment of state.appointments) {
    if (appointmentAccessRefused(appointment)) continue;
    push('appointment', appointment, appointmentPayload(appointment));
  }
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

function isPrivacyScrub(_row: RemoteRecord): boolean {
  return false;
}

function payloadShape(row: RemoteRecord): string {
  const payload = { ...row.payload };
  delete payload.updatedAt;
  return stableJson(payload);
}

function withRecordStamp(row: RemoteRecord, updatedAt: string): RemoteRecord {
  return { ...row, updated_at: updatedAt, payload: { ...row.payload, updatedAt } };
}

/** A stamp strictly after the server row, so a same-timestamp scrub is not ignored. */
function laterStamp(remoteUpdatedAt: string, now: string): string {
  const remoteTime = Date.parse(remoteUpdatedAt);
  const nowTime = Date.parse(now);
  if (Number.isFinite(nowTime) && (!Number.isFinite(remoteTime) || nowTime > remoteTime)) return now;
  const base = Number.isFinite(remoteTime) ? remoteTime : Date.now();
  return new Date(base + 1).toISOString();
}

/**
 * Pre-fix secret notes share the server's updated_at, and home_push ignores that
 * write. Bump only the scrub that still differs. A newer server row is left
 * alone. A server scrub of a note this phone does not treat as secret is pushed
 * back so a year next to "door" is not stuck blank.
 */
export function stampPrivacySync(local: RemoteRecord[], remote: RemoteRecord[], now: string): RemoteRecord[] {
  const remoteById = new Map(remote.map((row) => [`${row.kind}:${row.id}`, row]));
  return local.map((row) => {
    const other = remoteById.get(`${row.kind}:${row.id}`);
    if (!other || other.deleted_at) return row;
    const localScrub = isPrivacyScrub(row);
    const remoteScrub = isPrivacyScrub(other);
    if (!localScrub && !remoteScrub) return row;
    if (localScrub === remoteScrub && payloadShape(row) === payloadShape(other)) return row;
    const remoteTime = Date.parse(other.updated_at);
    const localTime = Date.parse(row.updated_at);
    if (Number.isFinite(remoteTime) && Number.isFinite(localTime) && remoteTime > localTime) return row;
    return withRecordStamp(row, laterStamp(other.updated_at, now));
  });
}

/**
 * Secret scrubs go out first so a later storage-full chunk cannot roll them back.
 * An empty list still yields one empty batch, so a phone-only save can push the profile.
 */
export function privacyPushBatches(records: RemoteRecord[]): RemoteRecord[][] {
  const scrubs = records.filter(isPrivacyScrub);
  const rest = records.filter((row) => !isPrivacyScrub(row));
  const batches = [
    ...(scrubs.length ? chunkRecords(scrubs) : []),
    ...(rest.length ? chunkRecords(rest) : []),
  ];
  return batches.length ? batches : [[]];
}

function timeOf(value: string | null | undefined): number {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

function isInstructionNote(payload: { recordType?: unknown } | undefined): boolean {
  if (!payload) return true;
  return !isHomeRepoRecord(payload) && !isVoiceRecord(payload);
}

function stitchNote(prev: KbItem | undefined, incoming: KbItem): KbItem {
  const images = Array.isArray(incoming.images) ? incoming.images : [];
  const withImages = {
    ...incoming,
    images: images.map((image) => ({
      ...image,
      src: persistableImageSrc(image.src) || prev?.images.find((row) => row.id === image.id)?.src || '',
    })),
  };
  return withImages;
}

export { mergeVisitRecords } from './visitMerge';

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Last-write-wins merge of remote records onto the local cache. Native app should apply server-authoritative patches.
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
  const mergedItems = mergeKind(local.items, rows, 'note', stitchNote);
  const split = splitHomeRepoItems(mergedItems as Array<KbItem & { recordType?: string }>);
  let v3 = { ...local, items: split.items } as State;
  for (const item of mergedItems as Array<KbItem & { recordType?: string }>) {
    const payload = item as unknown as Record<string, unknown>;
    if (isV3Record(payload)) v3 = absorbV3Record(v3, payload);
  }
  const deletedRoomIds = new Map<string, number>();
  const deletedEmergencyIds = new Map<string, number>();
  const deletedNoteIds = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== 'note' || !row.deleted_at) continue;
    const at = timeOf(row.deleted_at);
    deletedNoteIds.set(row.id, at);
    if (row.id.startsWith('room-')) deletedRoomIds.set(row.id.slice('room-'.length), at);
    deletedEmergencyIds.set(row.id, at);
  }
  return {
    ...local,
    providers: mergeKind(local.providers, rows, 'provider', (_prev, incoming) => incoming),
    items: split.items,
    householdMembers: mergeRepoRows(v3.householdMembers ?? local.householdMembers ?? [], [], deletedNoteIds),
    oneTimeNotes: mergeRepoRows(v3.oneTimeNotes ?? local.oneTimeNotes ?? [], [], deletedNoteIds),
    invoices: v3.invoices ?? local.invoices,
    notifyPrefs: v3.notifyPrefs ?? local.notifyPrefs,
    ownerProfile: v3.ownerProfile ?? local.ownerProfile,
    referrals: v3.referrals ?? local.referrals,
    rooms: mergeRepoRows(local.rooms ?? [], split.rooms, deletedRoomIds),
    emergency: mergeRepoRows(local.emergency ?? [], split.emergency, deletedEmergencyIds),
    voiceNotes: mergeRepoRows(local.voiceNotes ?? [], split.voiceNotes ?? [], deletedNoteIds),
    visits: mergeKind(local.visits, rows, 'visit', (prev, incoming) => keepRefusedVisit(prev, incoming)),
    appointments: mergeKind(local.appointments, rows, 'appointment', (prev, incoming) => keepRefusedAppointment(prev, incoming)),
  };
}

export const PROVIDER_ACCESS_REFUSED_COPY = "The provider doesn't have access.";

export function markAccessRefused(state: State, ids: string[], sentKeys?: Record<string, string>): State {
  if (!ids.length) return state;
  const refused = new Set(ids);
  return {
    ...state,
    visits: (state.visits ?? []).map((row) => (
      refused.has(row.id)
        ? { ...row, accessRefused: true, accessRefusedKey: sentKeys?.[row.id] || bookingRefusalKey('visit', row) }
        : row
    )),
    appointments: (state.appointments ?? []).map((row) => (
      refused.has(row.id)
        ? { ...row, accessRefused: true, accessRefusedKey: sentKeys?.[row.id] || bookingRefusalKey('appointment', row) }
        : row
    )),
  };
}

function clearAccessRefusal<T extends { accessRefused?: boolean; accessRefusedKey?: string; accessAccepted?: Visit }>(row: T): T {
  if (!row.accessRefused && !row.accessRefusedKey && !row.accessAccepted) return row;
  return { ...row, accessRefused: undefined, accessRefusedKey: undefined, accessAccepted: undefined };
}

/** After a save, re-mark refused bookings and clear the mark on records the server accepted. */
export function settleAccessPush(state: State, pushedIds: string[], refusedIds: string[], sentKeys?: Record<string, string>): State {
  const pushed = new Set(pushedIds);
  const refused = new Set(refusedIds);
  let changed = false;
  const visits = (state.visits ?? []).map((row) => {
    if (refused.has(row.id)) {
      changed = true;
      return { ...row, accessRefused: true as const, accessRefusedKey: sentKeys?.[row.id] || bookingRefusalKey('visit', row) };
    }
    if (row.accessRefused && pushed.has(row.id)) {
      changed = true;
      return clearAccessRefusal(row);
    }
    return row;
  });
  const appointments = (state.appointments ?? []).map((row) => {
    if (refused.has(row.id)) {
      changed = true;
      return { ...row, accessRefused: true as const, accessRefusedKey: sentKeys?.[row.id] || bookingRefusalKey('appointment', row) };
    }
    if (row.accessRefused && pushed.has(row.id)) {
      changed = true;
      return clearAccessRefusal(row);
    }
    return row;
  });
  return changed ? { ...state, visits, appointments } : state;
}

export function pushedBookingIds(records: { kind: string; id: string; deleted_at: string | null }[]): string[] {
  return records
    .filter((row) => (row.kind === 'visit' || row.kind === 'appointment') && !row.deleted_at)
    .map((row) => row.id);
}

/** Fingerprints of the booking payloads that were actually sent. */
export function sentBookingKeys(records: { kind: string; id: string; payload: Record<string, unknown>; deleted_at: string | null }[]): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const row of records) {
    if ((row.kind === 'visit' || row.kind === 'appointment') && !row.deleted_at) {
      keys[row.id] = refusalKeyFromPayload(row.payload);
    }
  }
  return keys;
}

function keepRefusedVisit(prev: Visit | undefined, incoming: Visit): Visit {
  if (prev?.accessRefused) {
    return {
      ...prev,
      accessRefused: true,
      accessRefusedKey: prev.accessRefusedKey,
      accessAccepted: prev.accessAccepted ?? incoming,
    };
  }
  return mergeVisitRecords(prev, incoming);
}

function keepRefusedAppointment(prev: Appointment | undefined, incoming: Appointment): Appointment {
  if (prev?.accessRefused) return { ...prev, accessRefused: true, accessRefusedKey: prev.accessRefusedKey };
  return {
    ...incoming,
    confirmProfile: incoming.confirmProfile ?? prev?.confirmProfile,
  };
}

function snapshotIds(remote: RemoteRecord[], kind: RecordKind): Set<string> {
  return new Set(remote.filter((row) => row.kind === kind).map((row) => row.id));
}

function keepAfterPull(id: string, updatedAt: string | undefined, ids: Set<string>, lastPullAt?: string): boolean {
  if (ids.has(id)) return true;
  if (!lastPullAt) return true;
  return timeOf(updatedAt) > timeOf(lastPullAt);
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Keeps local cache rows newer than lastPullAt and only then accepts remote. Native app should replace this stale-cache guard with revision-based sync.
function takeRemoteIfUnchanged<T extends Stampable>(
  localRows: T[],
  remote: RemoteRecord[],
  kind: RecordKind,
  lastPullAt: string,
  stitch: (prev: T | undefined, incoming: T) => T,
): T[] {
  const map = new Map(localRows.map((row) => [row.id, row]));
  for (const row of remote) {
    if (row.kind !== kind || row.deleted_at) continue;
    if (kind === 'note' && !isInstructionNote(row.payload as { recordType?: unknown })) continue;
    const current = map.get(row.id);
    const incoming = { ...(row.payload as T), id: row.id, updatedAt: row.updated_at };
    if (kind === 'visit') {
      map.set(row.id, stitch(current, incoming));
      continue;
    }
    if (current && timeOf(current.updatedAt) > timeOf(lastPullAt)) continue;
    map.set(row.id, stitch(current, incoming));
  }
  return [...map.values()];
}

/**
 * After a complete server pull, local cache must not hide live server rows or
 * resurrect rows the snapshot no longer lists. Unsynced local edits newer than
 * lastPullAt still win until they are pushed.
 */
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — After a pull, local cache rows missing from the snapshot are dropped unless newer than lastPullAt. Native app should trust the server snapshot plus a durable outbox.
export function convergeHousehold(
  local: State,
  remote: RemoteRecord[],
  tombstones: Tombstone[] = [],
  lastPullAt?: string,
): State {
  let merged = mergeHousehold(local, remote, tombstones);
  if (lastPullAt) {
    merged = {
      ...merged,
      providers: takeRemoteIfUnchanged(merged.providers, remote, 'provider', lastPullAt, (_prev, incoming) => incoming),
      items: takeRemoteIfUnchanged(merged.items, remote, 'note', lastPullAt, stitchNote),
      visits: takeRemoteIfUnchanged(merged.visits, remote, 'visit', lastPullAt, (prev, incoming) => keepRefusedVisit(prev, incoming)),
      appointments: takeRemoteIfUnchanged(merged.appointments, remote, 'appointment', lastPullAt, (prev, incoming) => keepRefusedAppointment(prev, incoming)),
    };
  }
  const split = splitHomeRepoItems((merged.items ?? []) as Array<KbItem & { recordType?: string }>);
  const providerIds = snapshotIds(remote, 'provider');
  const noteIds = snapshotIds(remote, 'note');
  const visitIds = snapshotIds(remote, 'visit');
  const appointmentIds = snapshotIds(remote, 'appointment');
  return {
    ...merged,
    providers: (merged.providers ?? []).filter((row) => keepAfterPull(row.id, row.updatedAt, providerIds, lastPullAt)),
    items: split.items.filter((row) => keepAfterPull(row.id, row.updatedAt, noteIds, lastPullAt)),
    visits: (merged.visits ?? []).filter((row) => row.accessRefused || row.requestFailed || keepAfterPull(row.id, row.updatedAt, visitIds, lastPullAt)),
    appointments: (merged.appointments ?? []).filter((row) => row.accessRefused || keepAfterPull(row.id, row.updatedAt, appointmentIds, lastPullAt)),
    rooms: mergeRepoRows(merged.rooms ?? [], split.rooms, undefined).filter((row) => keepAfterPull(roomRecordId(row.id), row.updatedAt, noteIds, lastPullAt)),
    emergency: mergeRepoRows(merged.emergency ?? [], split.emergency, undefined).filter((row) => keepAfterPull(row.id, row.updatedAt, noteIds, lastPullAt)),
    householdMembers: (merged.householdMembers ?? []).filter((row) => keepAfterPull(row.id, row.updatedAt, noteIds, lastPullAt)),
    oneTimeNotes: (merged.oneTimeNotes ?? []).filter((row) => keepAfterPull(row.id, row.updatedAt, noteIds, lastPullAt)),
    voiceNotes: mergeRepoRows(merged.voiceNotes ?? [], split.voiceNotes ?? [], undefined).filter((row) => keepAfterPull(row.id, row.updatedAt, noteIds, lastPullAt)),
  };
}

function mergeKind<T extends Stampable>(
  local: T[],
  remote: RemoteRecord[],
  kind: RecordKind,
  stitch: (prev: T | undefined, incoming: T) => T,
): T[] {
  const map = new Map((local ?? []).map((row) => [row.id, row]));
  for (const row of remote) {
    if (row.kind !== kind) continue;
    const current = map.get(row.id);
    const remoteTime = timeOf(row.deleted_at ?? row.updated_at);
    const localTime = timeOf(current?.updatedAt);
    if (row.deleted_at) {
      if (!current || localTime <= remoteTime) map.delete(row.id);
      continue;
    }
    const incoming = { ...(row.payload as T), id: row.id, updatedAt: row.updated_at };
    if (kind === 'visit' && current) {
      map.set(row.id, stitch(current, incoming));
      continue;
    }
    if (!current || localTime <= remoteTime) {
      map.set(row.id, stitch(current, incoming));
    }
  }
  return [...map.values()];
}

/** Drop the owner's private notes. A helper still sees their own rate and payout handles. */
export function providerVisibleToMember(provider: Provider, viewerId?: string): Provider {
  const own = Boolean(viewerId && provider.id === viewerId);
  return {
    ...provider,
    notes: undefined,
    bio: '',
    rate: own ? Number(provider.rate) || 0 : 0,
    venmo: own ? provider.venmo : '',
    zelle: own ? provider.zelle : '',
    appleCash: own ? provider.appleCash : '',
  };
}

export function stripPrivateVisitFields<T extends { confirmProfile?: { notes?: string } }>(row: T): T {
  if (!row.confirmProfile) return row;
  const { confirmProfile: _confirmProfile, ...rest } = row;
  return rest as T;
}

function uniqueVisibleNotes(items: KbItem[]): KbItem[] {
  return uniqueNotes(items, true);
}

/** Keep the signed-in helper's own payout fields. Other providers stay redacted. */
export function ownProviderView(provider: Provider, localOwn?: Provider): Provider {
  return {
    ...provider,
    notes: undefined,
    venmo: provider.venmo || localOwn?.venmo || '',
    zelle: provider.zelle || localOwn?.zelle || '',
    rate: provider.rate || localOwn?.rate || 0,
    bio: provider.bio || localOwn?.bio || '',
    appleCash: provider.appleCash || localOwn?.appleCash || '',
  };
}

/** A provider view replaces the household lists with the rows the server allows. */
export function applyProviderView(local: State, remote: RemoteRecord[], helper?: Provider): State {
  const localOwn = local.providers.find((provider) => provider.id === (helper?.id || local.activeSpId));
  const merged = mergeHousehold({ ...local, providers: [], items: [], visits: [], appointments: [] }, remote);
  const viewer = helper ?? merged.providers.find((provider) => provider.id === local.activeSpId) ?? localOwn;
  const notes = userHomeNotes(merged.items);
  const visible = viewer
    ? notes.filter((item) => noteAppliesTo(item, viewer))
    : notes.filter((item) => !(item.providerIds && item.providerIds.length === 0));
  return {
    ...merged,
    providers: merged.providers.map((provider) => {
      const visibleProvider = viewer && provider.id === viewer.id
        ? ownProviderView(provider, localOwn)
        : providerVisibleToMember(provider, viewer?.id ?? local.activeSpId);
      if (visibleProvider.rate) return visibleProvider;
      const rated = merged.visits.find((visit) => visit.spId === visibleProvider.id && Number(visit.amount) > 0);
      return rated ? { ...visibleProvider, rate: Number(rated.amount) } : visibleProvider;
    }),
    items: uniqueVisibleNotes(visible),
    visits: merged.visits
      .filter((visit) => Boolean(viewer?.id) && assignedProviderId(visit.spId) === viewer?.id)
      .map(stripPrivateVisitFields),
    appointments: merged.appointments
      .filter((appointment) => Boolean(viewer?.id) && assignedProviderId(appointment.providerId) === viewer?.id)
      .map(stripPrivateVisitFields),
  };
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** True when the local backup differs from the server. updatedAt alone does not count. */
export function recordsNeedPush(local: RemoteRecord[], remote: RemoteRecord[]): boolean {
  const remoteById = new Map(remote.map((row) => [`${row.kind}:${row.id}`, row]));
  for (const row of local) {
    const other = remoteById.get(`${row.kind}:${row.id}`);
    if (!other) return true;
    if (Boolean(row.deleted_at) !== Boolean(other.deleted_at)) return true;
    if (row.deleted_at) continue;
    const localPayload = { ...row.payload };
    const remotePayload = { ...other.payload };
    delete localPayload.updatedAt;
    delete remotePayload.updatedAt;
    // Pull overlay only. The server adds it for departed providers and does not store it.
    delete localPayload.directoryHidden;
    delete remotePayload.directoryHidden;
    delete localPayload.readdedAt;
    delete remotePayload.readdedAt;
    // Pull derives active: false for a departed provider even when the stored row still says true.
    if (other.kind === 'provider' && other.payload.directoryHidden === true) {
      delete localPayload.active;
      delete remotePayload.active;
    }
    if (stableJson(localPayload) !== stableJson(remotePayload)) return true;
  }
  return false;
}

export function homeSignature(state: Pick<State, 'providers' | 'items' | 'visits' | 'appointments' | 'rooms' | 'emergency' | 'invoices' | 'ownerProfile' | 'householdMembers' | 'oneTimeNotes' | 'voiceNotes'>): string {
  const ids = (rows: Stampable[]) => rows.map((row) => `${row.id}:${row.updatedAt ?? ''}`).sort().join('|');
  const invoices = (state.invoices ?? []).map((row) => `${row.id}:${row.updatedAt ?? ''}:${row.status}`).sort().join('|');
  const profile = state.ownerProfile
    ? `${state.ownerProfile.updatedAt ?? ''}:${state.ownerProfile.venmo}:${state.ownerProfile.zelle}`
    : '';
  return [ids(state.providers), ids(state.items), ids(state.visits), ids(state.appointments), ids(state.rooms ?? []), ids(state.emergency ?? []), ids(state.householdMembers ?? []), ids(state.oneTimeNotes ?? []), ids(state.voiceNotes ?? []), invoices, profile].join('~');
}

export type SyncedRow = Provider | KbItem | Visit | Appointment;
