import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { HOME_STORAGE_KEY, emptyHomeState } from '../data/load';
import type { State } from './types';
import {
  clearHomeCache,
  readMeta,
  readMode,
  writeMeta,
  writeMode,
  type HouseholdMode,
} from './householdCache';
import { generateHouseholdKey, keyOk, mergeHousehold, normalizeKey, setResidentLabel } from './household';
import { homeDelete, homePull } from './householdRemote';

export type SyncPhase = 'local' | 'syncing' | 'backed-up' | 'offline';

const SYNC_LABEL: Record<SyncPhase, string> = {
  local: 'On this phone',
  syncing: 'Syncing',
  'backed-up': 'Backed up',
  offline: 'On this phone — backup will retry',
};

interface HouseholdApi {
  mode: HouseholdMode;
  demo: boolean;
  epoch: number;
  name: string;
  address: string;
  recoveryKey: string;
  syncLabel: string;
  syncPhase: SyncPhase;
  syncWarning: string;
  setSync: (phase: SyncPhase, warning?: string) => void;
  setProfile: (name: string, address: string) => void;
  startHome: (input: { name: string; address: string; initial?: State }) => void;
  tryDemo: () => void;
  leaveDemo: () => void;
  openKey: (key: string) => Promise<void>;
  deleteHome: () => Promise<void>;
}

const HouseholdContext = createContext<HouseholdApi | null>(null);

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<HouseholdMode>(() => readMode());
  const [epoch, setEpoch] = useState(0);
  const [profile, setProfileState] = useState(() => {
    const meta = readMeta();
    return { name: meta?.name ?? '', address: meta?.address ?? '' };
  });
  const [syncPhase, setSyncPhase] = useState<SyncPhase>('local');
  const [syncWarning, setSyncWarning] = useState('');

  const bump = useCallback((next: HouseholdMode) => {
    writeMode(next);
    setMode(next);
    setEpoch((value) => value + 1);
  }, []);

  const setProfile = useCallback((name: string, address: string) => {
    setProfileState({ name, address });
  }, []);

  const setSync = useCallback((phase: SyncPhase, warning = '') => {
    setSyncPhase(phase);
    setSyncWarning(warning);
  }, []);

  const startHome = useCallback(
    (input: { name: string; address: string; initial?: State }) => {
      const name = input.name.replace(/\s+/g, ' ').trim();
      const address = input.address.replace(/\s+/g, ' ').trim();
      if (!name && !address) throw new Error('Add a name or an address.');
      const now = new Date().toISOString();
      localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(input.initial ?? emptyHomeState()));
      writeMeta({
        key: generateHouseholdKey(),
        homeId: null,
        name: name || address,
        address,
        profileUpdatedAt: now,
        tombstones: [],
      });
      setProfileState({ name: name || address, address });
      setSyncPhase('local');
      setSyncWarning('');
      bump('home');
    },
    [bump],
  );

  const tryDemo = useCallback(() => {
    setSyncPhase('local');
    bump('demo');
  }, [bump]);

  const leaveDemo = useCallback(() => {
    const meta = readMeta();
    setProfileState({ name: meta?.name ?? '', address: meta?.address ?? '' });
    bump(meta?.key ? 'home' : 'choose');
  }, [bump]);

  const openKey = useCallback(
    async (raw: string) => {
      const key = normalizeKey(raw);
      if (!keyOk(key)) throw new Error('That recovery code doesn’t look right.');
      const pulled = await homePull(key);
      const state = mergeHousehold(emptyHomeState(), pulled.records, []);
      localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(state));
      writeMeta({
        key,
        homeId: pulled.home.id,
        name: pulled.home.name,
        address: pulled.home.address,
        profileUpdatedAt: pulled.home.updated_at,
        tombstones: [],
      });
      setProfileState({ name: pulled.home.name, address: pulled.home.address });
      setSyncPhase('backed-up');
      setSyncWarning('');
      bump('home');
    },
    [bump],
  );

  const deleteHome = useCallback(async () => {
    const meta = readMeta();
    if (meta?.key) await homeDelete(meta.key);
    clearHomeCache();
    setProfileState({ name: '', address: '' });
    setSyncPhase('local');
    setSyncWarning('');
    bump('choose');
  }, [bump]);

  setResidentLabel(mode === 'demo' ? 'Alex' : 'You');
  const recoveryKey = mode === 'home' ? (readMeta()?.key ?? '') : '';

  const value = useMemo<HouseholdApi>(
    () => ({
      mode,
      demo: mode === 'demo',
      epoch,
      name: profile.name,
      address: profile.address,
      recoveryKey,
      syncLabel: SYNC_LABEL[syncPhase],
      syncPhase,
      syncWarning,
      setSync,
      setProfile,
      startHome,
      tryDemo,
      leaveDemo,
      openKey,
      deleteHome,
    }),
    [
      mode,
      epoch,
      profile,
      recoveryKey,
      syncPhase,
      syncWarning,
      setSync,
      setProfile,
      startHome,
      tryDemo,
      leaveDemo,
      openKey,
      deleteHome,
    ],
  );

  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

export function useHousehold(): HouseholdApi {
  const value = useContext(HouseholdContext);
  if (!value) throw new Error('useHousehold must be used inside HouseholdProvider');
  return value;
}
