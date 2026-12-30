import { useEffect, useMemo, useState } from 'react';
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
  rows: ProviderAccessRow[];
  byId: Record<string, ProviderAccessRow>;
  statusFor: (spId: string) => ProviderAccessStatus | undefined;
  canBook: (spId: string) => boolean;
} {
  const [rows, setRows] = useState<ProviderAccessRow[]>([]);
  const [ready, setReady] = useState(demo || readMode() !== 'home');

  useEffect(() => {
    if (demo || readMode() !== 'home') {
      setRows([]);
      setReady(true);
      return;
    }
    const homeId = readMeta()?.homeId;
    if (!homeId) {
      setRows([]);
      setReady(true);
      return;
    }
    let stop = false;
    const refresh = () => {
      void loadHomeProviderAccess(homeId).then((next) => {
        if (stop) return;
        setRows(next);
        setReady(true);
      }).catch(() => {
        if (!stop) setReady(true);
      });
    };
    refresh();
    const unsubscribe = watchHomeProviderAccess(homeId, refresh);
    return () => {
      stop = true;
      unsubscribe();
    };
  }, [demo]);

  const byId = useMemo(() => accessByProvider(rows), [rows]);
  return {
    ready,
    rows,
    byId,
    statusFor: (spId: string) => byId[spId]?.status,
    canBook: (spId: string) => demo || byId[spId]?.status === 'active',
  };
}
