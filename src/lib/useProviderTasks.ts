import { useEffect, useState } from 'react';
import { homeIdFilter, watchHomeTables } from './homeRealtime';
import { readMeta, readMode } from './householdCache';
import { noteFromRemotePayload } from './noteConflict';
import { supabase } from './supabaseClient';
import type { KbItem } from './types';

export interface ProviderHomeTask {
  item: KbItem;
  assigneeLabel: string;
}

export interface ProviderHomeTasks {
  homeId: string;
  homeName: string;
  homeAddress: string;
  spId: string;
  tasks: ProviderHomeTask[];
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export function homeTasksFromUnknown(data: unknown): ProviderHomeTasks[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((raw: Record<string, unknown> | null) => {
    const homeId = text(raw?.home_id);
    if (!raw || !homeId) return [];
    const rows = Array.isArray(raw.tasks) ? raw.tasks as Record<string, unknown>[] : [];
    return [{
      homeId,
      homeName: text(raw.home_name) || 'Another home',
      homeAddress: text(raw.home_address),
      spId: text(raw.sp_id),
      tasks: rows.flatMap((row) => {
        const payload = row?.payload;
        if (!payload || typeof payload !== 'object') return [];
        const task = noteFromRemotePayload(payload as Record<string, unknown>, text(row.id), text(row.updated_at));
        const label = text(row.assignee_label);
        return task && label ? [{ item: task, assigneeLabel: label }] : [];
      }),
    }];
  });
}

/** Tasks in the provider's other homes. The open home already has its own copy in state. */
export function useProviderTasks(enabled: boolean): ProviderHomeTasks[] {
  const [homes, setHomes] = useState<ProviderHomeTasks[]>([]);
  const homeIds = homes.map((home) => home.homeId).sort().join(',');

  useEffect(() => {
    if (!enabled || readMode() !== 'home') return;
    let stop = false;
    let timer = 0;
    const load = async () => {
      const { data, error } = await supabase.rpc('provider_tasks_across_homes');
      // A failed refresh keeps the last list instead of telling the provider they have nothing to do.
      if (stop || error) return;
      const openHome = readMeta()?.homeId ?? '';
      setHomes(homeTasksFromUnknown(data).filter((home) => home.homeId !== openHome));
    };
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 500);
    };
    const whenVisible = () => {
      if (document.visibilityState === 'visible') soon();
    };
    void load();
    const poll = window.setInterval(whenVisible, 60_000);
    document.addEventListener('visibilitychange', whenVisible);
    const watches = homeIds
      ? homeIds.split(',').map((homeId) => watchHomeTables(`provider-tasks-${homeId}`, [{ table: 'records', filter: homeIdFilter(homeId) }], soon))
      : [];
    return () => {
      stop = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', whenVisible);
      watches.forEach((watch) => watch.unsubscribe());
    };
  }, [enabled, homeIds]);

  return homes;
}
