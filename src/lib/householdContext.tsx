import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { HOME_CLIENT_ID, emptyHomeState } from '../data/load';
import type { AccountHome } from './account';
import type { State } from './types';
import {
  clearHomeCache,
  loadHomeState,
  metaCanOpen,
  readMeta,
  readMode,
  readSideMeta,
  rememberSideMeta,
  usesMemberSync,
  writeHomeState,
  writeMeta,
  writeMode,
  type HomeMeta,
  type HouseholdMode,
} from './householdCache';
import { currentRoleSide, rememberRoleHome, type RoleSide } from './roleView';
import { isHomeAdminMeta } from './coOwner';
import { customerPhoneKnownOnLoad, homeCanPullPhone, savedCustomerPhone } from './customerPhone';
import { applyProviderView, convergeHousehold, generateHouseholdKey, keyOk, normalizeKey, resolvedHomePhone, setResidentLabel } from './household';
import { threadIdFor } from './inbox';
import { clearLostAccessNotice, rememberHomeNotice } from './homeNotice';
import { homeDelete, homeDeleteById, homePull, memberPull, providerPull } from './householdRemote';
import { cleanPhone, phoneProblem } from './providers';
import { persistAccountPhone, readSignupPhone, rememberSignupPhone } from './signupPhone';
import { withOwnPayout } from './ownPayout';
import { ownerSetupHeld, refreshOwnerSetupPending } from './ownerSetup';

export type SyncPhase = 'local' | 'syncing' | 'backed-up' | 'offline' | 'blocked';

const SYNC_LABEL: Record<SyncPhase, string> = {
  local: 'On this phone',
  syncing: 'Syncing',
  'backed-up': 'Backed up',
  offline: 'On this phone — backup will retry',
  blocked: 'Stopped',
};

/** The local record for a home being opened: the open home, or the one last left on that side. */
function priorMeta(side: RoleSide, matches: (meta: HomeMeta) => boolean): HomeMeta | null {
  const open = readMeta();
  if (open && !open.unattached && currentRoleSide({ meta: open }) === side && matches(open)) return open;
  const saved = readSideMeta(side);
  return saved && matches(saved) ? saved : null;
}

interface HouseholdApi {
  mode: HouseholdMode;
  demo: boolean;
  epoch: number;
  name: string;
  address: string;
  phone: string;
  /** False until local storage or the first pull says whether a phone is saved. */
  phoneKnown: boolean;
  recoveryKey: string;
  syncLabel: string;
  syncPhase: SyncPhase;
  syncWarning: string;
  profileTick: number;
  setSync: (phase: SyncPhase, warning?: string) => void;
  setProfile: (name: string, address: string, phone: string) => void;
  markPhoneKnown: () => void;
  savePhone: (phone: string) => string;
  startHome: (input: { name: string; address: string; phone?: string; initial?: State }) => void;
  tryDemo: () => void;
  leaveDemo: () => void;
  openKey: (key: string, fallbackPhone?: string) => Promise<void>;
  openAccountHome: (home: AccountHome) => Promise<void>;
  enterUnattachedRole: (side: RoleSide) => void;
  /** Reopen the home last left on this side from this device. False when none is saved. */
  resumeRole: (side: RoleSide) => boolean;
  closeHome: () => void;
  leaveHome: (notice: string) => void;
  deleteHome: () => Promise<void>;
}

const HouseholdContext = createContext<HouseholdApi | null>(null);

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<HouseholdMode>(() => readMode());
  const [epoch, setEpoch] = useState(0);
  const [profile, setProfileState] = useState(() => {
    const meta = readMeta();
    return { name: meta?.name ?? '', address: meta?.address ?? '', phone: meta?.phone ?? '' };
  });
  const [phoneKnown, setPhoneKnown] = useState(() => {
    const meta = readMeta();
    return customerPhoneKnownOnLoad({
      phone: meta?.phone ?? '',
      mode: readMode(),
      canPull: homeCanPullPhone(meta),
    });
  });
  const [profileTick, setProfileTick] = useState(0);
  const [syncPhase, setSyncPhase] = useState<SyncPhase>('local');
  const [syncWarning, setSyncWarning] = useState('');

  const bump = useCallback((next: HouseholdMode) => {
    writeMode(next);
    setMode(next);
    setEpoch((value) => value + 1);
  }, []);

  const setProfile = useCallback((name: string, address: string, phone: string) => {
    setProfileState({ name, address, phone });
    setPhoneKnown(true);
  }, []);

  const markPhoneKnown = useCallback(() => {
    setPhoneKnown(true);
  }, []);

  const savePhone = useCallback((raw: string) => {
    const phone = cleanPhone(raw);
    const problem = phoneProblem(phone);
    if (problem) return problem;
    const meta = readMeta();
    if (!meta || !isHomeAdminMeta(meta)) return 'Open the home on this phone first.';
    writeMeta({ ...meta, phone, profileUpdatedAt: new Date().toISOString() });
    if (savedCustomerPhone(phone)) {
      rememberSignupPhone(phone);
      void persistAccountPhone(phone).catch(() => undefined);
    }
    setProfileState((current) => ({ ...current, phone }));
    setPhoneKnown(true);
    setProfileTick((value) => value + 1);
    return '';
  }, []);

  const setSync = useCallback((phase: SyncPhase, warning = '') => {
    setSyncPhase(phase);
    setSyncWarning(warning);
  }, []);

  const startHome = useCallback(
    (input: { name: string; address: string; phone?: string; initial?: State }) => {
      const name = input.name.replace(/\s+/g, ' ').trim();
      const address = input.address.replace(/\s+/g, ' ').trim();
      const phone = cleanPhone(input.phone ?? '');
      const phoneIssue = phoneProblem(phone);
      if (phoneIssue) throw new Error(phoneIssue);
      if (!name && !address) throw new Error('Add a name or an address.');
      const now = new Date().toISOString();
      writeHomeState(input.initial ?? emptyHomeState(), { homeId: null, role: 'customer' });
      writeMeta({
        key: generateHouseholdKey(),
        homeId: null,
        name: name || address,
        address,
        phone,
        profileUpdatedAt: now,
        tombstones: [],
      });
      setProfileState({ name: name || address, address, phone });
      setPhoneKnown(true);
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
    const nextMode = meta && metaCanOpen(meta) ? 'home' : 'choose';
    setProfileState({ name: meta?.name ?? '', address: meta?.address ?? '', phone: meta?.phone ?? '' });
    setPhoneKnown(customerPhoneKnownOnLoad({
      phone: meta?.phone ?? '',
      mode: nextMode,
      canPull: homeCanPullPhone(meta),
    }));
    bump(nextMode);
  }, [bump]);

  const openKey = useCallback(
    async (raw: string, fallbackPhone = '') => {
      if (readMode() !== 'demo' && await refreshOwnerSetupPending()) {
        throw new Error('Create your home first.');
      }
      const key = normalizeKey(raw);
      if (!keyOk(key)) throw new Error('That recovery code doesn’t look right.');
      const pulled = await homePull(key);
      const previousMeta = priorMeta('owner', (meta) => meta.key === key);
      const previous = previousMeta ? loadHomeState(previousMeta) : emptyHomeState();
      const state = convergeHousehold(
        { ...previous, persona: 'customer' },
        pulled.records,
        previousMeta?.tombstones ?? [],
        previousMeta?.lastPullAt,
      );
      const pulledPhone = resolvedHomePhone(pulled.home, fallbackPhone);
      const adoptedSignupPhone = !savedCustomerPhone(pulledPhone) && Boolean(readSignupPhone());
      const phone = savedCustomerPhone(pulledPhone) ? pulledPhone : (readSignupPhone() || pulledPhone);
      rememberSideMeta();
      writeMeta({
        key,
        homeId: pulled.home.id,
        role: 'customer',
        isOwner: true,
        spId: null,
        name: pulled.home.name,
        address: pulled.home.address,
        phone,
        timezone: pulled.home.timezone || undefined,
        profileUpdatedAt: adoptedSignupPhone ? new Date().toISOString() : pulled.home.updated_at,
        tombstones: previousMeta?.tombstones ?? [],
        lastPullAt: new Date().toISOString(),
      });
      writeHomeState(state, { homeId: pulled.home.id, role: 'customer' });
      setProfileState({ name: pulled.home.name, address: pulled.home.address, phone });
      setPhoneKnown(true);
      setSyncPhase('backed-up');
      setSyncWarning('');
      bump('home');
    },
    [bump],
  );

  const openAccountHome = useCallback(
    async (home: AccountHome) => {
      if (readMode() !== 'demo' && home.role !== 'co_owner' && await refreshOwnerSetupPending()) {
        throw new Error('Create your home first.');
      }
      const alreadyOpen = () => {
        const meta = readMeta();
        if (readMode() !== 'home' || !meta?.homeId || meta.homeId !== home.id) return false;
        if (home.role === 'co_owner') return meta.role === 'co_owner' || meta.coOwner === true;
        if (home.role === 'provider') return meta.role === 'provider';
        return meta.role !== 'provider' && meta.role !== 'co_owner';
      };
      const finishOpen = (wasOpen: boolean) => {
        if (!wasOpen) bump('home');
      };
      const openAsMember = home.role === 'co_owner'
        || (home.role === 'customer' && !home.recovery_key)
        || (home.role !== 'provider' && usesMemberSync({ key: home.recovery_key ?? '', homeId: home.id, role: home.role, isOwner: home.is_owner }));
      if (openAsMember && home.role !== 'provider') {
        const wasOpen = alreadyOpen();
        const pulled = await memberPull(home.id);
        const previousMeta = priorMeta('owner', (meta) => meta.homeId === home.id);
        const previous = previousMeta ? loadHomeState(previousMeta) : emptyHomeState();
        const state = convergeHousehold(
          { ...previous, persona: 'customer', activeSpId: '' },
          pulled.records,
          previousMeta?.tombstones ?? [],
          previousMeta?.lastPullAt,
        );
        const pulledPhone = resolvedHomePhone(pulled.home, home.phone ?? '');
        const phone = savedCustomerPhone(pulledPhone) ? pulledPhone : (readSignupPhone() || pulledPhone);
        rememberSideMeta();
        writeMeta({
          key: '',
          homeId: pulled.home.id,
          role: home.role === 'co_owner' ? 'co_owner' : 'customer',
          isOwner: home.role === 'co_owner' ? false : home.is_owner !== false,
          coOwner: home.role === 'co_owner',
          spId: null,
          name: pulled.home.name,
          address: pulled.home.address,
          phone,
          timezone: pulled.home.timezone || undefined,
          profileUpdatedAt: !savedCustomerPhone(pulledPhone) && savedCustomerPhone(phone) ? new Date().toISOString() : pulled.home.updated_at,
          tombstones: previousMeta?.tombstones ?? [],
          lastPullAt: new Date().toISOString(),
        });
        writeHomeState(state, { homeId: pulled.home.id, role: home.role === 'co_owner' ? 'co_owner' : 'customer', coOwner: home.role === 'co_owner' });
        setProfileState({ name: pulled.home.name, address: pulled.home.address, phone });
        setPhoneKnown(true);
        setSyncPhase('backed-up');
        setSyncWarning('');
        clearLostAccessNotice();
        finishOpen(wasOpen);
        return;
      }
      if (home.role === 'provider') {
        const wasOpen = alreadyOpen();
        const pulled = await providerPull(home.id);
        const spId = home.sp_id || '';
        const previousMeta = priorMeta('provider', (meta) => meta.homeId === home.id);
        const previous = previousMeta ? loadHomeState(previousMeta) : emptyHomeState();
        const state = applyProviderView(
          {
            ...previous,
            persona: 'provider',
            activeSpId: spId,
            providers: withOwnPayout(previous.providers, home.id, spId),
            threads: spId ? [{ id: threadIdFor(spId), spId, clientId: HOME_CLIENT_ID }] : previous.threads,
          },
          pulled.records,
        );
        const pulledPhone = resolvedHomePhone(pulled.home, home.phone ?? '');
        const phone = savedCustomerPhone(pulledPhone) ? pulledPhone : (readSignupPhone() || pulledPhone);
        rememberSideMeta();
        writeMeta({
          key: '',
          homeId: home.id,
          role: 'provider',
          spId,
          name: pulled.home.name,
          address: pulled.home.address,
          phone,
          timezone: pulled.home.timezone || undefined,
          profileUpdatedAt: !savedCustomerPhone(pulledPhone) && savedCustomerPhone(phone) ? new Date().toISOString() : pulled.home.updated_at,
          tombstones: [],
          lastPullAt: new Date().toISOString(),
        });
        writeHomeState(state, { homeId: home.id, role: 'provider' });
        setProfileState({ name: pulled.home.name, address: pulled.home.address, phone });
        setPhoneKnown(true);
        setSyncPhase('backed-up');
        setSyncWarning('');
        clearLostAccessNotice();
        finishOpen(wasOpen);
        return;
      }
      if (!home.recovery_key) throw new Error('This home is missing a recovery key.');
      await openKey(home.recovery_key, home.phone ?? '');
      clearLostAccessNotice();
    },
    [bump, openKey],
  );

  const enterUnattachedRole = useCallback(
    (side: RoleSide) => {
      const current = readMeta();
      if (current?.homeId) rememberRoleHome(currentRoleSide({ meta: current }), current.homeId);
      rememberSideMeta(current);
      writeMeta({
        key: '',
        homeId: null,
        role: side === 'provider' ? 'provider' : 'customer',
        isOwner: side === 'owner',
        unattached: true,
        spId: null,
        name: '',
        address: '',
        phone: '',
        profileUpdatedAt: new Date().toISOString(),
        tombstones: [],
      });
      setProfileState({ name: '', address: '', phone: '' });
      setPhoneKnown(true);
      setSyncPhase('local');
      setSyncWarning('');
      bump('home');
    },
    [bump],
  );

  const resumeRole = useCallback(
    (side: RoleSide) => {
      if (ownerSetupHeld()) return false;
      const saved = readSideMeta(side);
      if (!saved) return false;
      rememberSideMeta();
      writeMeta(saved);
      setProfileState({ name: saved.name, address: saved.address, phone: saved.phone });
      setPhoneKnown(customerPhoneKnownOnLoad({ phone: saved.phone, mode: 'home', canPull: homeCanPullPhone(saved) }));
      setSyncPhase('local');
      setSyncWarning('');
      bump('home');
      return true;
    },
    [bump],
  );

  const closeHome = useCallback(() => {
    writeMode('choose');
    setMode('choose');
    setEpoch((value) => value + 1);
  }, []);

  const leaveHome = useCallback((notice: string) => {
    rememberHomeNotice(notice);
    clearHomeCache();
    setProfileState({ name: '', address: '', phone: '' });
    setPhoneKnown(true);
    setSyncPhase('local');
    setSyncWarning('');
    bump('choose');
  }, [bump]);

  const deleteHome = useCallback(async () => {
    const meta = readMeta();
    if (meta?.key) await homeDelete(meta.key);
    else if (meta?.homeId && isHomeAdminMeta(meta)) await homeDeleteById(meta.homeId);
    clearHomeCache();
    setProfileState({ name: '', address: '', phone: '' });
    setPhoneKnown(true);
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
      phone: profile.phone,
      phoneKnown,
      recoveryKey,
      syncLabel: syncPhase === 'blocked' && syncWarning ? syncWarning : SYNC_LABEL[syncPhase],
      syncPhase,
      syncWarning,
      profileTick,
      setSync,
      setProfile,
      markPhoneKnown,
      savePhone,
      startHome,
      tryDemo,
      leaveDemo,
      openKey,
      openAccountHome,
      enterUnattachedRole,
      resumeRole,
      closeHome,
      leaveHome,
      deleteHome,
    }),
    [
      mode,
      epoch,
      profile,
      phoneKnown,
      recoveryKey,
      syncPhase,
      syncWarning,
      profileTick,
      setSync,
      setProfile,
      markPhoneKnown,
      savePhone,
      startHome,
      tryDemo,
      leaveDemo,
      openKey,
      openAccountHome,
      enterUnattachedRole,
      resumeRole,
      closeHome,
      leaveHome,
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
