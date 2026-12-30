/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import type { KbItem, Provider, State } from '../lib/types';
import { HouseHome } from './houseHome';
import { KnowledgeItem } from './knowledge';

const maria: Provider = {
  id: 'sp-maria',
  name: 'Maria Alvarez',
  kind: 'cleaner',
  service: 'Cleaner',
  bio: '',
  rate: 0,
  durationMin: 60,
  venmo: '',
  zelle: '',
  phone: '',
  active: true,
  bookable: true,
  color: '#165B33',
  slotTemplates: [],
};

function kettleTask(): KbItem {
  return {
    id: 'task-kettle',
    title: 'Descale the kettle',
    body: '',
    category: 'tasks',
    noteGroup: 'tasks',
    audienceMode: 'override',
    audience: ['cleaner'],
    providerIds: ['sp-maria'],
    images: [],
    createdAt: '2026-12-30T12:00:00.000Z',
    updatedAt: '2026-12-30T12:00:00.000Z',
    taskSpId: 'sp-maria',
    taskSpKind: 'cleaner',
    taskAssignedAt: '2026-12-30T12:00:00.000Z',
  };
}

function ownerState(patch: Partial<State> = {}): State {
  return {
    ...emptyHomeState(),
    rooms: [{ id: 'kitchen', label: 'Kitchen', category: 'kitchen', photo: '', blurb: '', hotspots: [] }],
    providers: [maria],
    ...patch,
  };
}

function renderApp(state: State, path = '/house') {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial: state, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/knowledge/new" element={<KnowledgeItem />} />
              <Route path="/knowledge/:id" element={<KnowledgeItem />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Homebook Tasks header', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('shows Tasks with Add Task and no count for owners and co-owners', () => {
    renderApp(ownerState({ items: [kettleTask()] }));
    const header = screen.getByTestId('homebook-group-tasks');
    expect(header.textContent).toContain('Tasks');
    expect(screen.getByTestId('add-category-tasks').textContent).toBe('Add Task');
    expect(screen.getByRole('link', { name: 'Add Task' }).getAttribute('href')).toBe('/knowledge/new?group=tasks');
    expect(screen.queryByTestId('task-count')).toBeNull();
    expect(header.textContent).not.toMatch(/\d+ tasks?/);
    expect(screen.getByTestId('add-category-rooms_large_items').className).toBe(screen.getByTestId('add-category-tasks').className);
    expect(screen.getByRole('link', { name: /Descale the kettle/ }).getAttribute('href')).toBe('/knowledge/task-kettle');
    cleanup();

    renderApp(ownerState({ persona: 'customer', items: [kettleTask()] }));
    expect(screen.getByRole('link', { name: 'Add Task' })).toBeTruthy();
    expect(screen.queryByTestId('task-count')).toBeNull();
  });

  it('opens the add-task flow from Add Task so the owner can assign a provider', async () => {
    const user = userEvent.setup();
    renderApp(ownerState());
    await user.click(screen.getByTestId('add-category-tasks'));
    expect(screen.getByTestId('task-composer')).toBeTruthy();
    expect(screen.getByTestId('note-group-tasks').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('task-assignee')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Maria Alvarez · Cleaner' })).toBeTruthy();
  });

  it('lets providers see the Tasks group without Add Task or a count', () => {
    renderApp(ownerState({
      persona: 'provider',
      activeSpId: 'sp-maria',
      items: [kettleTask()],
    }));
    expect(screen.getByTestId('homebook-group-tasks')).toBeTruthy();
    expect(screen.queryByTestId('add-category-tasks')).toBeNull();
    expect(screen.queryByTestId('task-count')).toBeNull();
    expect(screen.getByRole('link', { name: /Descale the kettle/ })).toBeTruthy();
  });
});
