import { formatDayTime } from './time';
import type { Provider, Visit } from './types';

export function upcomingVisitChoices(visits: Visit[], now = Date.now()): Visit[] {
  return visits
    .filter((visit) => visit.status === 'scheduled' || visit.status === 'awaiting')
    .filter((visit) => +new Date(visit.end || visit.start) >= now - 60 * 60 * 1000)
    .sort((a, b) => +new Date(a.start) - +new Date(b.start));
}

export function upcomingVisitLabel(visit: Visit, providers: Provider[]): string {
  const provider = providers.find((row) => row.id === visit.spId);
  const who = provider?.name?.trim() || visit.title?.trim() || 'Home visit';
  return `${who} · ${formatDayTime(visit.start)}`;
}
