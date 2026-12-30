import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { freshState, STORAGE_KEY } from '../data/load';
import { demoOwners, mergeAllOwners } from '../lib/coOwner';
import { MODE_KEY } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { HouseHome } from './houseHome';
import { KnowledgeItem } from './knowledge';
import { ThreadPage } from './messages';
import { ProvidersPage } from './people';
import { SchedulePage } from './schedule';
import { SpSchedule } from './work';

vi.mock('../components/MapView', () => ({ DayMap: () => null }));

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
  };
}

function renderRoute(initialEntry: string, mutate?: (state: ReturnType<typeof freshState>) => ReturnType<typeof freshState>) {
  const initial = mutate ? mutate(freshState()) : freshState();
  return renderToStaticMarkup(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: STORAGE_KEY, fresh: freshState, trackUpdates: false }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/house" element={<HouseHome />} />
              <Route path="/people" element={<ProvidersPage />} />
              <Route path="/schedule" element={<SchedulePage />} />
              <Route path="/sp/schedule" element={<SpSchedule />} />
              <Route path="/messages/:threadId" element={<ThreadPage />} />
              <Route path="/knowledge/new" element={<KnowledgeItem />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('condensed Homebook home page, People 3-subtab directory, and unified Owner labels', () => {
  beforeEach(() => {
    const storage = memoryStorage();
    storage.setItem(MODE_KEY, 'demo');
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('sessionStorage', memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('condenses the Homebook home page, removes Coming up/Emergency/Fix Queue/Photos, keeps Family/Pets note groups, puts hero property toggle & tabs above Providers, and aligns Providers header actions', () => {
    const html = renderRoute('/house');

    // No Emergency button, no Fix Queue, no Coming up section, no Home photos. Family/Pets note groups stay so category notes can surface.
    expect(html).not.toContain('>Emergency<');
    expect(html).not.toContain('data-testid="fix-queue"');
    expect(html).not.toContain('Fix Queue');
    expect(html).not.toContain('data-testid="coming-up"');
    expect(html).not.toContain('>Coming up<');
    expect(html).not.toContain('data-testid="home-photos"');
    expect(html).not.toContain('Home photos');
    expect(html).not.toContain('class="grid-2"');
    expect(html).toContain('data-testid="homebook-group-family_pets"');
    expect(html).toContain('data-testid="homebook-group-family"');
    expect(html).toContain('data-testid="homebook-group-pets"');
    expect(html).toContain('Family/Pets');

    // Hero includes property switcher dropdown when multiple properties exist
    expect(html).toContain('data-testid="hero-home-switcher"');

    // Book | Access | 1-Time | Packets | Pending appears above Providers
    const tabsIndex = html.indexOf('data-testid="homebook-tabs"');
    const providersIndex = html.indexOf('data-testid="home-providers"');
    expect(tabsIndex).toBeGreaterThan(-1);
    expect(providersIndex).toBeGreaterThan(tabsIndex);

    // Providers header has Add Provider right next to Providers and Schedule on the top right
    const providersHeadingIdx = html.indexOf('>Providers<');
    const addProviderIdx = html.indexOf('data-testid="add-category-providers"');
    const scheduleLinkIdx = html.indexOf('data-testid="providers-schedule-link"');
    expect(providersHeadingIdx).toBeGreaterThan(-1);
    expect(addProviderIdx).toBeGreaterThan(providersHeadingIdx);
    expect(scheduleLinkIdx).toBeGreaterThan(addProviderIdx);
    expect(html).toContain('>Add Provider<');
    expect(html).toContain('href="/providers/new"');
    expect(html).toContain('>Schedule ›<');
    expect(html).toContain('href="/schedule"');

    // Rooms/Large Items header shows Add Room/Item button instead of summed item counts
    expect(html).toContain('data-testid="add-category-rooms_large_items"');
    expect(html).toContain('>Add Room/Item<');
    expect(html).toContain('href="/knowledge/new?group=rooms_large_items"');
    expect(html).toContain('data-testid="add-category-family-pets"');
    expect(html).toContain('>Add Family/Pet<');
    expect(html).toContain('href="/knowledge/new?group=family_pets"');
    expect(html).toContain('data-testid="homebook-group-tasks"');
    expect(html).toContain('data-testid="add-category-tasks"');
    expect(html).toContain('>Add Task<');
    expect(html).toContain('href="/knowledge/new?group=tasks"');
    expect(html).not.toContain('data-testid="task-count"');
    expect(html).not.toMatch(/\d+ tasks?( · \d+ done)?/);
    expect(html).not.toContain('>Add Family<');
    expect(html).not.toContain('>Add Pet<');
    expect(html).not.toContain('data-testid="add-category-family"');
    expect(html).not.toContain('data-testid="add-category-pets"');

    // No item/note count pills on category headers
    expect(html).not.toContain('hb-pill-muted');
  });

  it('pre-selects the category on New Note when navigated from a category Add button', () => {
    const roomsHtml = renderRoute('/knowledge/new?group=rooms_large_items');
    expect(roomsHtml).toContain('aria-checked="true" class="hb-pill hb-pill-dark" data-testid="note-group-rooms_large_items"');

    const familyHtml = renderRoute('/knowledge/new?group=family');
    expect(familyHtml).toContain('aria-checked="true" class="hb-pill hb-pill-dark" data-testid="note-group-family"');

    const petsHtml = renderRoute('/knowledge/new?group=pets');
    expect(petsHtml).toContain('aria-checked="true" class="hb-pill hb-pill-dark" data-testid="note-group-pets"');

    const familyPetsHtml = renderRoute('/knowledge/new?group=family_pets');
    expect(familyPetsHtml).toContain('data-testid="family-pets-choice-hint"');
    expect(familyPetsHtml).toContain('data-testid="note-group-family"');
    expect(familyPetsHtml).toContain('data-testid="note-group-pets"');
    expect(familyPetsHtml).not.toContain('data-testid="note-group-rooms_large_items"');
    expect(familyPetsHtml).not.toContain('aria-checked="true" class="hb-pill hb-pill-dark" data-testid="note-group-family"');
    expect(familyPetsHtml).not.toContain('aria-checked="true" class="hb-pill hb-pill-dark" data-testid="note-group-pets"');
  });

  it('renders People directory with Providers, Family & Pets, and Owners subtabs in order', () => {
    const providersHtml = renderRoute('/people');
    const providersTabIdx = providersHtml.indexOf('Providers (');
    const familyTabIdx = providersHtml.indexOf('Family &amp; Pets (');
    const ownersTabIdx = providersHtml.indexOf('Owners (');
    expect(providersTabIdx).toBeGreaterThan(-1);
    expect(familyTabIdx).toBeGreaterThan(providersTabIdx);
    expect(ownersTabIdx).toBeGreaterThan(familyTabIdx);
    expect(providersHtml).not.toContain('Co-owners');

    // Family & Pets subtab renders family members and pets with photos
    const familyHtml = renderRoute('/people?tab=family');
    expect(familyHtml).toContain('data-testid="family-pets-directory"');
    expect(familyHtml).toContain('Leo Chen');
    expect(familyHtml).toContain('Maya Chen');
    expect(familyHtml).toContain('Miso');

    // Owners subtab renders all owners labeled Owner (and accepts legacy ?tab=coowners)
    const ownersHtml = renderRoute('/people?tab=owners');
    expect(ownersHtml).toContain('data-testid="co-owner-panel"');
    expect(ownersHtml).toContain('Alex Chen');
    expect(ownersHtml).toContain('Sarah Chen');
    expect(ownersHtml).toContain('>Owner<');
    expect(ownersHtml).not.toContain('Co-owner');

    const legacyOwnersHtml = renderRoute('/people?tab=coowners');
    expect(legacyOwnersHtml).toContain('data-testid="co-owner-panel"');
  });

  it('merges primary and invited owners uniformly as owners', () => {
    expect(demoOwners().map((row) => row.name)).toEqual(['Alex Chen', 'Sarah Chen']);
    const merged = mergeAllOwners(
      [{ id: 'u2', userId: 'u2', name: 'Sarah Chen', contact: 'sarah@chen.io', email: 'sarah@chen.io', status: 'active', createdAt: '2026-12-02T00:00:00.000Z' }],
      [
        { user_id: 'u1', email: 'alex@chen.io', is_owner: true, created_at: '2026-11-01T00:00:00.000Z' },
        { user_id: 'u2', email: 'sarah@chen.io', is_owner: false, created_at: '2026-12-02T00:00:00.000Z' },
      ],
      { userId: 'u1', name: 'Alex Chen' },
    );
    expect(merged).toHaveLength(2);
    expect(merged.map((row) => row.name)).toEqual(['Alex Chen', 'Sarah Chen']);
  });

  it('defaults Schedule to List view and opens Calendar on the next 30 days unless 7 days is chosen', () => {
    const listHtml = renderRoute('/schedule');
    expect(listHtml).toContain('data-testid="schedule-view-toggle"');
    expect(listHtml).toContain('data-testid="schedule-list"');
    expect(listHtml).toContain('>Request visit<');
    expect(listHtml).toContain('>New event<');
    expect(listHtml).toContain('data-testid="schedule-request-visit"');
    expect(listHtml).toContain('data-testid="schedule-new-event"');
    expect(listHtml).not.toContain('Book a visit');
    expect(listHtml).not.toContain('btn-soft');
    expect(listHtml).not.toContain('data-testid="schedule-calendar"');
    expect(listHtml).not.toContain('data-testid="calendar-range-toggle"');

    const calDefaultHtml = renderRoute('/schedule?view=calendar');
    expect(calDefaultHtml).toContain('data-testid="schedule-calendar"');
    expect(calDefaultHtml).toContain('data-testid="calendar-range-toggle"');
    expect(calDefaultHtml).toContain('>Next 7 days<');
    expect(calDefaultHtml).toContain('>Next 30 days<');
    expect(calDefaultHtml).toContain('data-testid="calendar-30d"');
    expect(calDefaultHtml).not.toContain('data-testid="calendar-7d"');
    expect(calDefaultHtml.match(/data-testid="calendar-day-cell"/g)?.length).toBe(30);

    const cal7Html = renderRoute('/schedule?view=calendar&range=7d');
    expect(cal7Html).toContain('data-testid="calendar-7d"');
    expect(cal7Html.match(/data-testid="calendar-day-cell"/g)?.length).toBe(7);

    const cal30Html = renderRoute('/schedule?view=calendar&range=30d');
    expect(cal30Html).toContain('data-testid="calendar-30d"');
    expect(cal30Html.match(/data-testid="calendar-day-cell"/g)?.length).toBe(30);
  });

  it('hides the emoji and Save to Homebook toggle in chat until a message is clicked', () => {
    const threadHtml = renderRoute('/messages/thread-jordan');
    expect(threadHtml).toContain('data-testid="message-bubble"');
    expect(threadHtml).not.toContain('data-testid="reaction-row"');
    expect(threadHtml).not.toContain('data-testid="save-house-rule"');
  });

  it('preserves Family/Pets Homebook groups and Schedule List/Calendar toggle for Provider persona without leaking owner hero switcher', () => {
    const asProvider = (state: ReturnType<typeof freshState>) => ({
      ...state,
      persona: 'provider' as const,
      activeSpId: 'sp-jordan',
    });

    const providerHouseHtml = renderRoute('/house', asProvider);
    expect(providerHouseHtml).not.toContain('data-testid="hero-home-switcher"');
    expect(providerHouseHtml).toContain('data-testid="homebook-group-rooms_large_items"');
    expect(providerHouseHtml).toContain('data-testid="homebook-group-family_pets"');
    expect(providerHouseHtml).toContain('data-testid="homebook-group-pets"');
    expect(providerHouseHtml).not.toContain('data-testid="add-category-family-pets"');
    expect(providerHouseHtml).not.toContain('>Add Family/Pet<');
    expect(providerHouseHtml).toContain('data-testid="homebook-group-tasks"');
    expect(providerHouseHtml).not.toContain('data-testid="add-category-tasks"');
    expect(providerHouseHtml).not.toContain('>Add Task<');
    expect(providerHouseHtml).not.toContain('data-testid="task-count"');

    const providerScheduleHtml = renderRoute('/sp/schedule', asProvider);
    expect(providerScheduleHtml).toContain('data-testid="schedule-view-toggle"');
    expect(providerScheduleHtml).toContain('data-testid="schedule-list"');

    const providerCalendarHtml = renderRoute('/sp/schedule?view=calendar', asProvider);
    expect(providerCalendarHtml).toContain('data-testid="calendar-30d"');
    expect(providerCalendarHtml).not.toContain('data-testid="calendar-7d"');
    expect(providerCalendarHtml.match(/data-testid="calendar-day-cell"/g)?.length).toBe(30);
  });
});
