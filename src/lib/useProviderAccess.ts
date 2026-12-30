import { useCallback, useEffect, useMemo, useState } from 'react';
import { readMeta, readMode } from './householdCache';
import {
  accessByProvider,
  loadHomeProviderAccess,
  watchHomeProviderAccess,
  type ProviderAccessRow,
  type ProviderAccessStatus,
} from './providerAccess';

export function useProviderAccess(demo: boolean): {
  ready: boolean;
  error: string;
  retry: () => void;
  rows: ProviderAccessRow[];
  byId: Record<string, ProviderAccessRow>;
  statusFor: (spId: string) => ProviderAccessStatus | undefined;
  canBook: (spId: string) => boolean;
} {
  const [rows, setRows] = useState<ProviderAccessRow[]>([]);
  const [ready, setReady] = useState(demo || readMode() !== 'home');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const retry = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (demo || readMode() !== 'home') {
      setRows([]);
      setError('');
      setReady(true);
      return;
    }
    const homeId = readMeta()?.homeId;
    if (!homeId) {
      setRows([]);
      setError('');
      setReady(true);
      return;
    }
    let stop = false;
    const refresh = () => {
      void loadHomeProviderAccess(homeId).then((next) => {
        if (stop) return;
        setRows(next);
        setError('');
        setReady(true);
      }).catch((caught: unknown) => {
        if (stop) return;
        setRows([]);
        setError(caught instanceof Error ? caught.message : 'Provider access could not be loaded.');
        setReady(true);
      });
    };
    refresh();
    const unsubscribe = watchHomeProviderAccess(homeId, refresh);
    return () => {
      stop = true;
      unsubscribe();
    };
  }, [demo, tick]);

  const byId = useMemo(() => accessByProvider(rows), [rows]);
  return {
    ready,
    error,
    retry,
    rows,
    byId,
    statusFor: (spId: string) => byId[spId]?.status,
    canBook: (spId: string) => demo || (!error && byId[spId]?.status === 'active'),
  };
}
