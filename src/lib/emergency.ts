export type ShutoffKind = 'water' | 'electrical' | 'gas' | 'extinguisher' | 'super' | 'emergency' | 'vet';

export interface EmergencyRecord {
  id: string;
  kind: ShutoffKind;
  title: string;
  location: string;
  detail: string;
  phone?: string;
  photo?: string;
  updatedAt?: string;
}

export const EMERGENCY_KEY = 'homebook.emergency.v1';

export const SHUTOFF_LABEL: Record<ShutoffKind, string> = {
  water: 'Main water',
  electrical: 'Electrical panel',
  gas: 'Gas shutoff',
  extinguisher: 'Fire extinguisher',
  super: 'Building super',
  emergency: 'Emergency',
  vet: 'Vet',
};

export function demoEmergency(): EmergencyRecord[] {
  return [
    { id: 'em-water', kind: 'water', title: 'Main water shutoff', location: 'Hall closet, left of the vacuum', detail: 'Blue valve. Turn clockwise until it stops.', photo: 'images/vacuum.svg' },
    { id: 'em-panel', kind: 'electrical', title: 'Electrical panel', location: 'Kitchen, behind the pantry door', detail: 'Breakers are labeled. The apartment main is the top switch.', photo: 'images/espresso.svg' },
    { id: 'em-gas', kind: 'gas', title: 'Gas shutoff', location: 'Behind the stove', detail: 'Turn the valve a quarter turn so it sits across the pipe.', photo: 'images/espresso.svg' },
    { id: 'em-ext', kind: 'extinguisher', title: 'Fire extinguisher', location: 'Inside the hall closet door', detail: 'Pull the pin, aim at the base, squeeze.', photo: 'images/lockbox.svg' },
    { id: 'em-super', kind: 'super', title: 'Mr. Ruiz, building super', location: 'Basement office', detail: 'Weekdays until 5. After hours use the building line.', phone: '212-555-0160' },
    { id: 'em-911', kind: 'emergency', title: 'Building emergency line', location: 'Lobby desk', detail: 'If the desk is empty, call this line, then Alex.', phone: '212-555-0100' },
    { id: 'em-vet', kind: 'vet', title: 'Village Vet', location: 'Hudson Street', detail: 'Miso’s clinic. The carrier is on top of the hall closet.', phone: '212-555-0194', photo: 'images/harness.svg' },
  ];
}

export function readEmergencyCache(
  storage: Pick<Storage, 'getItem'> = localStorage,
  demo = false,
): EmergencyRecord[] {
  try {
    const parsed = JSON.parse(storage.getItem(EMERGENCY_KEY) ?? '') as EmergencyRecord[];
    if (Array.isArray(parsed) && parsed.length) return parsed;
  } catch {
    /* Use the seeded sheet when the cache is empty. */
  }
  return demo ? demoEmergency() : [];
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Emergency shutoffs are cached in localStorage for offline display. Native app should keep this in the home replica fed by the server.
export function writeEmergencyCache(rows: EmergencyRecord[], storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(EMERGENCY_KEY, JSON.stringify(rows));
}

export function ensureEmergencyCache(demo: boolean, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): EmergencyRecord[] {
  const rows = readEmergencyCache(storage, demo);
  if (rows.length) writeEmergencyCache(rows, storage);
  return rows;
}

export function emergencyReadyOffline(storage: Pick<Storage, 'getItem'>, demo = false): boolean {
  return readEmergencyCache(storage, demo).length > 0;
}
