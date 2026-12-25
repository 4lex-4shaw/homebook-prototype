/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FixQueue } from '../components/FixQueue';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, freshState, HOME_STORAGE_KEY, STORAGE_KEY, loadState } from '../data/load';
import { loadHomeState } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { mergePhase4 } from '../lib/providerRemote';
import { StoreProvider } from '../lib/store';
import type { HouseIssue, State } from '../lib/types';
import { HouseHome } from './houseHome';
import { CustomerHome } from './home';
import { SpToday } from './work';

const restockIssue: HouseIssue = {
  id: 'iss-soap',
  kind: 'restock',
  title: 'Dish soap is low',
  room: 'Kitchen',
  urgency: 'soon',
  status: 'open',
  spId: 'sp-maria',
  note: 'The blue bottle is almost empty.',
  createdAt: '2026-12-24T10:00:00.000Z',
};

const fixIssue: HouseIssue = {
  id: 'iss-latch',
  kind: 'issue',
  title: 'Balcony latch sticks',
  room: 'Entry',
  urgency: 'today',
  status: 'open',
  spId: 'sp-maria',
  note: 'Needs a firm lift to lock.',
  createdAt: '2026-12-24T10:05:00.000Z',
};

function withIssues(issues: HouseIssue[], persona: State['persona'] = 'customer'): State {
  return {
    ...emptyHomeState(),
    persona,
    activeSpId: persona === 'provider' ? 'sp-maria' : '',
    issues,
  };
}

function renderApp(path: string, initial: State, route: string, element: ReactElement) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={route} element={element} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

function uiFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return uiFiles(path);
    return /\.(tsx|ts)$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : [];
  });
}

describe('restock queue removal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('hides restock items and keeps the fix queue', () => {
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: withIssues([restockIssue, fixIssue]), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <FixQueue />
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );

    expect(screen.getByTestId('fix-queue')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Fix Queue' })).toBeTruthy();
    expect(screen.getByText('Balcony latch sticks')).toBeTruthy();
    expect(screen.queryByText('Dish soap is low')).toBeNull();
    expect(screen.queryByText('Restock & Fix Queue')).toBeNull();
    expect(screen.queryByTestId('restock-queue')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restocked' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ordered' })).toBeNull();
  });

  it('does not show a restock queue on the owner house home', () => {
    renderApp('/house', withIssues([restockIssue, fixIssue]), '/house', <HouseHome />);
    expect(screen.queryByTestId('restock-queue')).toBeNull();
    expect(screen.queryByText('Restock & Fix Queue')).toBeNull();
    expect(screen.queryByText('Dish soap is low')).toBeNull();
    expect(screen.getByTestId('fix-queue')).toBeTruthy();
    expect(screen.getByText('Balcony latch sticks')).toBeTruthy();
  });

  it('does not show a restock queue on the owner home page', () => {
    renderApp('/', withIssues([restockIssue, fixIssue]), '/', <CustomerHome />);
    expect(screen.queryByTestId('restock-queue')).toBeNull();
    expect(screen.queryByText('Restock & Fix Queue')).toBeNull();
    expect(screen.queryByText('Dish soap is low')).toBeNull();
    expect(screen.getByTestId('fix-queue')).toBeTruthy();
  });

  it('does not offer Running low on the provider today page', () => {
    renderApp('/sp', { ...freshState(), persona: 'provider', activeSpId: 'sp-maria', issues: [] }, '/sp', <SpToday />);
    expect(screen.getByTestId('helper-flags')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Report issue' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Running low' })).toBeNull();
    expect(screen.queryByTestId('restock-sheet')).toBeNull();
  });

  it('loads a saved home payload that still contains restock rows', () => {
    const saved = {
      ...emptyHomeState(),
      issues: [restockIssue, fixIssue],
      messages: [{
        id: 'msg-legacy-restock',
        threadId: 'thread-maria',
        from: 'provider' as const,
        body: 'Dish soap is running low.',
        createdAt: '2026-12-24T10:00:00.000Z',
        kind: 'card' as const,
        card: { kind: 'restock_alert' as const, title: 'Dish soap is low', body: 'Kitchen · soon', issueId: 'iss-soap' },
      }],
    };
    localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(saved));
    const loaded = loadHomeState();
    expect(loaded.issues.map((row) => row.id)).toEqual(['iss-soap', 'iss-latch']);
    expect(loaded.issues[0]?.kind).toBe('restock');
    expect(loaded.issues[0]?.status).toBe('open');
    expect(loaded.messages[0]?.card?.kind).toBe('restock_alert');
  });

  it('loads a saved demo payload that still contains restock rows', () => {
    const saved = {
      ...emptyHomeState(),
      issues: [restockIssue],
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    const loaded = loadState();
    expect(loaded.issues.some((row) => row.id === 'iss-soap' && row.kind === 'restock')).toBe(true);
  });

  it('merges remote restock rows without dropping them from household state', () => {
    const next = mergePhase4(emptyHomeState(), {
      issues: [{
        client_id: 'iss-soap',
        kind: 'restock',
        title: 'Dish soap is low',
        room: 'Kitchen',
        urgency: 'soon',
        status: 'ordered',
        sp_id: 'sp-maria',
        note: '',
        created_at: '2026-12-22T12:00:00.000Z',
      }],
    });
    expect(next.issues?.[0]?.kind).toBe('restock');
    expect(next.issues?.[0]?.status).toBe('ordered');
  });

  it('keeps restock queue copy out of production UI files', () => {
    const files = [...uiFiles(join(process.cwd(), 'src/pages')), ...uiFiles(join(process.cwd(), 'src/components'))];
    const hits = files.flatMap((file) => {
      const source = readFileSync(file, 'utf8');
      return ['RestockQueue', 'RestockSheet', 'restock-queue', 'restock-sheet', 'Restock & Fix Queue', 'Running low']
        .filter((needle) => source.includes(needle))
        .map((needle) => `${file}: ${needle}`);
    });
    expect(hits).toEqual([]);
  });
});
