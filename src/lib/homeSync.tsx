import { useEffect, useRef } from 'react';
import { forgetTombstones, readMeta, rememberTombstones, writeMeta } from './householdCache';
import { chunkRecords, collectTombstones, homeSignature, mergeHousehold, recordsFromState, resolvedHomePhone } from './household';
import { useHousehold } from './householdContext';
import { settleConfirmations } from './confirmVisit';
import { homeCreate, homePull, homePush } from './householdRemote';
import { useStore } from './store';
import type { State } from './types';

export function HomeSync() {
  const { state, replaceState } = useStore();
  const { mode, setSync, setProfile, profileTick } = useHousehold();
  const stateRef = useRef(state);
  const prev = useRef<State>(state);
  const skip = useRef(false);
  const running = useRef(false);
  const again = useRef(false);
  stateRef.current = state;

  const syncNow = useRef<() => Promise<void>>(async () => undefined);
  syncNow.current = async () => {
    if (mode !== 'home') return;
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    setSync('syncing');
    try {
      do {
        again.current = false;
        const meta = readMeta();
        if (!meta?.key) return;
        const settled = await settleConfirmations(meta.key, stateRef.current);
        if (settled !== stateRef.current) {
          stateRef.current = settled;
          skip.current = true;
          replaceState(settled);
        }
        const created = await homeCreate(meta.key, meta.name, meta.address);
        const now = new Date().toISOString();
        const tombs = readMeta()?.tombstones ?? [];
        const built = recordsFromState(stateRef.current, tombs, now);
        for (const chunk of chunkRecords(built.records)) {
          await homePush(meta.key, chunk, {
            name: meta.name,
            address: meta.address,
            phone: meta.phone ?? '',
            updated_at: meta.profileUpdatedAt,
          });
        }
        forgetTombstones(tombs);
        const pulled = await homePull(meta.key);
        const latest = readMeta() ?? meta;
        const base = stateRef.current;
        const merged = mergeHousehold(base, pulled.records, latest.tombstones);
        if (homeSignature(merged) !== homeSignature(base)) {
          skip.current = true;
          replaceState(merged);
        }
        if (Date.parse(pulled.home.updated_at) > Date.parse(latest.profileUpdatedAt)) {
          const phone = resolvedHomePhone(pulled.home, latest.phone);
          writeMeta({
            ...latest,
            homeId: created.id,
            name: pulled.home.name,
            address: pulled.home.address,
            phone,
            profileUpdatedAt: pulled.home.updated_at,
          });
          setProfile(pulled.home.name, pulled.home.address, phone);
        } else if (!latest.homeId) {
          writeMeta({ ...latest, homeId: created.id });
        }
        setSync('backed-up', built.skippedLarge ? 'A very long note stayed on this phone. Photos stay on this phone too.' : '');
      } while (again.current);
    } catch {
      setSync('offline');
    } finally {
      running.current = false;
    }
  };

  useEffect(() => {
    if (mode !== 'home') return;
    void syncNow.current();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow.current();
    }, 45_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void syncNow.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'home' || profileTick === 0) return;
    void syncNow.current();
  }, [mode, profileTick]);

  useEffect(() => {
    if (mode !== 'home') {
      prev.current = state;
      return;
    }
    if (skip.current) {
      skip.current = false;
      prev.current = state;
      return;
    }
    const tombs = collectTombstones(prev.current, state, new Date().toISOString());
    prev.current = state;
    if (tombs.length) rememberTombstones(tombs);
    const timer = window.setTimeout(() => void syncNow.current(), 800);
    return () => window.clearTimeout(timer);
  }, [state, mode]);

  return null;
}
