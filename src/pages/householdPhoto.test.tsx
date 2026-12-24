/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/ui';
import { emptyHomeState, HOME_STORAGE_KEY } from '../data/load';
import { loadHomeState } from '../lib/householdCache';
import { HouseholdProvider } from '../lib/householdContext';
import { StoreProvider } from '../lib/store';
import { HouseholdPage, PhotoPickerPage } from './v3';

const storeMemberPhoto = vi.fn();
const pushSharedHomeNow = vi.fn();

vi.mock('../lib/photoUpload', async () => {
  const actual = await vi.importActual<typeof import('../lib/photoUpload')>('../lib/photoUpload');
  return {
    ...actual,
    storeMemberPhoto: (...args: unknown[]) => storeMemberPhoto(...args),
  };
});

vi.mock('../lib/sharedPhoto', async () => {
  const actual = await vi.importActual<typeof import('../lib/sharedPhoto')>('../lib/sharedPhoto');
  return {
    ...actual,
    pushSharedHomeNow: (...args: unknown[]) => pushSharedHomeNow(...args),
  };
});

function jpegFile() {
  return new File(['jpeg-bytes'], 'member.jpg', { type: 'image/jpeg' });
}

function renderHousehold(path = '/household', initial = emptyHomeState()) {
  return render(
    <HouseholdProvider>
      <StoreProvider boot={{ initial, storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/household" element={<HouseholdPage />} />
              <Route path="/photo" element={<PhotoPickerPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StoreProvider>
    </HouseholdProvider>,
  );
}

describe('Household member photos', () => {
  beforeEach(() => {
    localStorage.clear();
    storeMemberPhoto.mockReset();
    pushSharedHomeNow.mockReset();
    pushSharedHomeNow.mockResolvedValue(undefined);
    storeMemberPhoto.mockImplementation(async (_file: File, memberId: string) => `media:member-${memberId}`);
    URL.createObjectURL = () => 'blob:member-preview';
    URL.revokeObjectURL = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it.each([
    ['Pet', 'Pepper'],
    ['Family member', 'Jordan Hale'],
    ['Child', 'Riley Chen'],
  ] as const)('keeps a photo when adding a %s and shows it on the household list', async (kindLabel, name) => {
    const user = userEvent.setup();
    renderHousehold();

    await user.click(screen.getByRole('button', { name: '+ Add' }));
    await user.upload(screen.getByTestId('member-add-photo'), jpegFile());
    expect(screen.getByTestId('member-photo-preview').getAttribute('src')).toBe('blob:member-preview');

    await user.type(screen.getByLabelText('Name'), name);
    await user.selectOptions(screen.getByLabelText('Type'), kindLabel);
    await user.click(screen.getByRole('button', { name: 'Save member' }));

    await waitFor(() => {
      expect(screen.getByText(name)).toBeTruthy();
    });
    expect(storeMemberPhoto).toHaveBeenCalled();
    const stored = JSON.parse(localStorage.getItem(HOME_STORAGE_KEY) || '{}') as {
      householdMembers?: Array<{ name: string; photo?: string }>;
    };
    const saved = stored.householdMembers?.find((row) => row.name === name);
    expect(saved?.photo?.startsWith('media:member-')).toBe(true);
    expect(saved?.photo).not.toBe('saved');
  });

  it('saves a chosen photo for an existing member and returns to the household list', async () => {
    const user = userEvent.setup();
    const initial = emptyHomeState();
    initial.householdMembers = [{
      id: 'mem-riley',
      kind: 'child',
      name: 'Riley Chen',
      detail: 'Age 6',
      updatedAt: '2026-12-24T12:00:00.000Z',
    }];
    renderHousehold('/photo?member=mem-riley', initial);

    await user.upload(screen.getByTestId('member-photo-picker'), jpegFile());
    expect(screen.getByTestId('member-photo-picker-preview').getAttribute('src')).toBe('blob:member-preview');
    await user.click(screen.getByRole('button', { name: 'Save Photo ✓' }));

    await waitFor(() => {
      expect(screen.getByText('Riley Chen')).toBeTruthy();
    });
    expect(storeMemberPhoto).toHaveBeenCalledWith(expect.any(File), 'mem-riley');
    const stored = JSON.parse(localStorage.getItem(HOME_STORAGE_KEY) || '{}') as {
      householdMembers?: Array<{ id: string; photo?: string }>;
    };
    expect(stored.householdMembers?.find((row) => row.id === 'mem-riley')?.photo).toBe('media:member-mem-riley');
  });

  it('still shows the saved member photo after the household file is reloaded', async () => {
    const saved = emptyHomeState();
    saved.householdMembers = [{
      id: 'mem-pepper',
      kind: 'pet',
      name: 'Pepper',
      detail: 'Beagle',
      photo: 'media:member-mem-pepper',
      updatedAt: '2026-12-24T12:00:00.000Z',
    }];
    localStorage.setItem(HOME_STORAGE_KEY, JSON.stringify(saved));
    render(
      <HouseholdProvider>
        <StoreProvider boot={{ initial: loadHomeState(), storageKey: HOME_STORAGE_KEY, fresh: emptyHomeState, trackUpdates: true }}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/household']}>
              <Routes>
                <Route path="/household" element={<HouseholdPage />} />
              </Routes>
            </MemoryRouter>
          </ToastProvider>
        </StoreProvider>
      </HouseholdProvider>,
    );
    expect(screen.getByText('Pepper')).toBeTruthy();
    const reloaded = loadHomeState();
    expect(reloaded.householdMembers?.find((row) => row.id === 'mem-pepper')?.photo).toBe('media:member-mem-pepper');
  });
});
