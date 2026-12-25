import { useEffect, useState } from 'react';
import { demoOwners } from './coOwner';
import { readMeta } from './householdCache';
import { useHousehold } from './householdContext';
import {
  HOME_OWNERS_CHANGED_EVENT,
  loadLiveHomeOwners,
  watchForeground,
  watchHomeOwnerMemberships,
} from './homeOwners';

export function useHomeOwnerCount(demo: boolean): number | null {
  const { epoch, phone } = useHousehold();
  const homeId = demo ? 'demo' : (readMeta()?.homeId ?? '');
  const [snapshot, setSnapshot] = useState<{ homeId: string; count: number } | null>(() => (
    demo ? { homeId: 'demo', count: demoOwners().length } : null
  ));

  useEffect(() => {
    if (demo) {
      setSnapshot({ homeId: 'demo', count: demoOwners().length });
      return;
    }
    const requestHomeId = readMeta()?.homeId ?? '';
    setSnapshot((current) => (current?.homeId === requestHomeId ? current : null));
    if (!requestHomeId) return;

    let cancelled = false;
    const refresh = () => {
      const startedHomeId = readMeta()?.homeId ?? '';
      if (!startedHomeId || startedHomeId !== requestHomeId) return;
      void loadLiveHomeOwners({ phone })
        .then((owners) => {
          if (cancelled) return;
          if ((readMeta()?.homeId ?? '') !== startedHomeId) return;
          setSnapshot({ homeId: startedHomeId, count: owners.length });
        })
        .catch(() => undefined);
    };

    refresh();
    const stopForeground = watchForeground(() => {
      if (!cancelled) refresh();
    });
    const stopMemberships = watchHomeOwnerMemberships(requestHomeId, () => {
      if (!cancelled) refresh();
    });
    const onOwnersChanged = () => {
      if (!cancelled) refresh();
    };
    window.addEventListener(HOME_OWNERS_CHANGED_EVENT, onOwnersChanged);
    return () => {
      cancelled = true;
      stopForeground();
      stopMemberships();
      window.removeEventListener(HOME_OWNERS_CHANGED_EVENT, onOwnersChanged);
    };
  }, [demo, epoch, homeId, phone]);

  if (demo) return demoOwners().length;
  if (!snapshot || snapshot.homeId !== homeId) return null;
  return snapshot.count;
}
