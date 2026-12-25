import { useEffect, useState } from 'react';
import { rememberProviderBusySlots, providerBusySlotsFor } from './providerBusy';
import type { ProviderBusySlot } from './providerIdentity';
import { pullProviderBusySlots } from './providerIdentityRemote';

export function useProviderBusySlots(spId: string): ProviderBusySlot[] {
  const [slots, setSlots] = useState<ProviderBusySlot[]>(() => providerBusySlotsFor(spId));
  useEffect(() => {
    if (!spId) {
      setSlots([]);
      return;
    }
    let stop = false;
    setSlots(providerBusySlotsFor(spId));
    void pullProviderBusySlots(spId)
      .then((rows) => {
        rememberProviderBusySlots(spId, rows);
        if (!stop) setSlots(rows);
      })
      .catch(() => {
        if (!stop) setSlots(providerBusySlotsFor(spId));
      });
    return () => {
      stop = true;
    };
  }, [spId]);
  return slots;
}
