import { useEffect, useState } from 'react';
import { readMeta } from './householdCache';
import { consolidateProviderSchedule, type ConsolidatedProviderJob } from './providerIdentity';
import { pullProviderScheduleAcrossHomes } from './providerIdentityRemote';

export function useProviderSchedule(): { jobs: ConsolidatedProviderJob[]; ready: boolean } {
  const [jobs, setJobs] = useState<ConsolidatedProviderJob[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stop = false;
    const homeId = readMeta()?.homeId ?? '';
    void pullProviderScheduleAcrossHomes()
      .then((homes) => {
        if (!stop) setJobs(consolidateProviderSchedule(homes, homeId));
      })
      .catch(() => {
        if (!stop) setJobs([]);
      })
      .finally(() => {
        if (!stop) setReady(true);
      });
    return () => {
      stop = true;
    };
  }, []);
  return { jobs, ready };
}
