export const QUICK_SETUP_KEY = 'homebook.quickSetup.v1';

export type QuickSetupId = 'entry' | 'helper' | 'note';

export interface QuickSetupItem {
  id: QuickSetupId;
  title: string;
  href: string;
  done: boolean;
}

export interface QuickSetupState {
  dismissed: boolean;
  visited: QuickSetupId[];
}

export function emptyQuickSetup(): QuickSetupState {
  return { dismissed: false, visited: [] };
}

export function readQuickSetup(storage: Pick<Storage, 'getItem'> = localStorage): QuickSetupState {
  try {
    const raw = storage.getItem(QUICK_SETUP_KEY);
    if (!raw) return emptyQuickSetup();
    const parsed = JSON.parse(raw) as QuickSetupState;
    return {
      dismissed: parsed.dismissed === true,
      visited: Array.isArray(parsed.visited) ? parsed.visited.filter((id): id is QuickSetupId => id === 'entry' || id === 'helper' || id === 'note') : [],
    };
  } catch {
    return emptyQuickSetup();
  }
}

export function writeQuickSetup(state: QuickSetupState, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(QUICK_SETUP_KEY, JSON.stringify(state));
}

export function markQuickSetupVisit(id: QuickSetupId, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): QuickSetupState {
  const current = readQuickSetup(storage);
  if (!current.visited.includes(id)) current.visited = [...current.visited, id];
  writeQuickSetup(current, storage);
  return current;
}

export function dismissQuickSetup(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): QuickSetupState {
  const current = { ...readQuickSetup(storage), dismissed: true };
  writeQuickSetup(current, storage);
  return current;
}

export function quickSetupItems(input: {
  hasEntry: boolean;
  hasHelper: boolean;
  hasNote: boolean;
  visited?: QuickSetupId[];
}): QuickSetupItem[] {
  const visited = new Set(input.visited ?? []);
  return [
    { id: 'entry', title: 'Add Entry & Wi-Fi', href: '/house', done: input.hasEntry || visited.has('entry') },
    { id: 'helper', title: 'Invite First Helper', href: '/people?invite=1', done: input.hasHelper || visited.has('helper') },
    { id: 'note', title: 'Add First Room Note', href: '/knowledge/new', done: input.hasNote || visited.has('note') },
  ];
}

export function quickSetupComplete(items: QuickSetupItem[]): boolean {
  return items.every((item) => item.done);
}

/** Co-owners inherit the inviting owner's finished setup, including homes set up before this flag existed. */
export function hideQuickSetupForJoinedHome(input: {
  demo: boolean;
  joinedExistingHome: boolean;
  dismissed: boolean;
  complete: boolean;
  visitedCount: number;
  serverCompleted?: boolean;
  establishedAccount?: boolean;
  firstHomeSession?: boolean;
}): boolean {
  if (input.demo) return false;
  if (input.joinedExistingHome) return true;
  if (input.dismissed) return true;
  if (input.complete) return true;
  if (input.serverCompleted) return true;
  if (input.establishedAccount && !input.firstHomeSession) return true;
  return false;
}
