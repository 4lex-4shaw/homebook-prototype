/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { recordsFromState } from '../lib/household';
import { PHOTO_SHARE_SYNC_FAILED } from '../lib/sharedPhoto';
import { ToastProvider } from './ui';

const saveHomePhoto = vi.fn();
const pushSharedHomeNow = vi.fn();

vi.mock('../lib/photoUpload', async () => {
  const actual = await vi.importActual<typeof import('../lib/photoUpload')>('../lib/photoUpload');
  return {
    ...actual,
    saveHomePhoto: (...args: unknown[]) => saveHomePhoto(...args),
  };
});

vi.mock('../lib/sharedPhoto', async () => {
  const actual = await vi.importActual<typeof import('../lib/sharedPhoto')>('../lib/sharedPhoto');
  return {
    ...actual,
    pushSharedHomeNow: (...args: unknown[]) => pushSharedHomeNow(...args),
  };
});

import { HomePhotoAdd } from './HomePhotoAdd';

function jpegFile() {
  return new File(['jpeg-bytes'], 'IMG_1001.jpg', { type: 'image/jpeg' });
}

describe('My home photo confirmation', () => {
  beforeEach(() => {
    saveHomePhoto.mockReset();
    pushSharedHomeNow.mockReset();
    pushSharedHomeNow.mockResolvedValue(undefined);
    URL.createObjectURL = () => 'blob:preview-photo';
    URL.revokeObjectURL = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  afterEach(() => {
    cleanup();
  });

  it('shows a preview with Save photo and Cancel and does not persist on select', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(
      <ToastProvider>
        <HomePhotoAdd rooms={[]} homeState={emptyHomeState()} onSaved={onSaved} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('home-add-photo'), jpegFile());

    expect(screen.getByTestId('photo-confirm')).toBeTruthy();
    expect(screen.getByTestId('photo-confirm-preview').getAttribute('src')).toBe('blob:preview-photo');
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByTestId('photo-confirm-room')).toHaveProperty('value', 'my-home');
    expect(saveHomePhoto).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('discards the photo on Cancel without uploading', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(
      <ToastProvider>
        <HomePhotoAdd rooms={[]} homeState={emptyHomeState()} onSaved={onSaved} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('home-add-photo'), jpegFile());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByTestId('photo-confirm')).toBeNull();
    expect(saveHomePhoto).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('uploads to homebook-media, writes household.records, and confirms on Save photo', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const savedRooms = [{
      id: 'my-home',
      label: 'My home',
      category: 'general' as const,
      photo: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg',
      photoCaption: 'Front door',
      blurb: '',
      hotspots: [],
    }];
    saveHomePhoto.mockResolvedValue({
      rooms: savedRooms,
      src: savedRooms[0]?.photo,
      roomId: 'my-home',
    });

    render(
      <ToastProvider>
        <HomePhotoAdd rooms={[]} homeState={emptyHomeState()} onSaved={onSaved} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('home-add-photo'), jpegFile());
    await user.type(screen.getByTestId('photo-confirm-caption'), 'Front door');
    await user.click(screen.getByRole('button', { name: 'Save photo' }));

    await waitFor(() => expect(saveHomePhoto).toHaveBeenCalledTimes(1));
    expect(saveHomePhoto).toHaveBeenCalledWith(expect.objectContaining({
      selectedRoomId: 'my-home',
      caption: 'Front door',
    }));
    expect(pushSharedHomeNow).toHaveBeenCalledWith(expect.objectContaining({
      rooms: savedRooms,
    }));
    expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({
      src: 'storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg',
      roomId: 'my-home',
    }));
    expect(savedRooms[0]?.photo.startsWith('storage:')).toBe(true);
    expect(savedRooms[0]?.photo.startsWith('media:')).toBe(false);
    expect(screen.getByText('Photo saved')).toBeTruthy();

    const local = emptyHomeState();
    local.rooms = savedRooms;
    const packed = recordsFromState(local, [], '2026-04-02T00:00:00.000Z');
    const roomRecord = packed.records.find((row) => row.payload.recordType === 'room');
    expect(roomRecord?.payload.photo).toBe('storage:ca2845ea-1d75-475d-984a-f5d1ef8cc5bc/rooms/room-my-home.jpg');
  });

  it('shows the shared-home sync error and keeps Save photo when the push fails', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    saveHomePhoto.mockResolvedValue({
      rooms: [{
        id: 'my-home',
        label: 'My home',
        category: 'general',
        photo: 'storage:home-1/rooms/room-my-home.jpg',
        blurb: '',
        hotspots: [],
      }],
      src: 'storage:home-1/rooms/room-my-home.jpg',
      roomId: 'my-home',
    });
    pushSharedHomeNow.mockRejectedValue(new Error(PHOTO_SHARE_SYNC_FAILED));

    render(
      <ToastProvider>
        <HomePhotoAdd rooms={[]} homeState={emptyHomeState()} onSaved={onSaved} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('home-add-photo'), jpegFile());
    await user.click(screen.getByRole('button', { name: 'Save photo' }));

    await waitFor(() => expect(screen.getByTestId('photo-confirm-error').textContent).toBe(PHOTO_SHARE_SYNC_FAILED));
    expect(screen.queryByText('Photo saved')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
