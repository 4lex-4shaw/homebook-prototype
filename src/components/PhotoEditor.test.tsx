/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyHomeState } from '../data/load';
import { PHOTO_SHARE_SYNC_FAILED } from '../lib/sharedPhoto';
import type { KbItem } from '../lib/types';
import { ToastProvider } from './ui';

const storeAndUploadPhoto = vi.fn();
const addImage = vi.fn();
const pushSharedHomeNow = vi.fn();

vi.mock('../lib/photoUpload', async () => {
  const actual = await vi.importActual<typeof import('../lib/photoUpload')>('../lib/photoUpload');
  return {
    ...actual,
    storeAndUploadPhoto: (...args: unknown[]) => storeAndUploadPhoto(...args),
  };
});

vi.mock('../lib/sharedPhoto', async () => {
  const actual = await vi.importActual<typeof import('../lib/sharedPhoto')>('../lib/sharedPhoto');
  return {
    ...actual,
    pushSharedHomeNow: (...args: unknown[]) => pushSharedHomeNow(...args),
    requireCloudPhotoSrc: (src: string) => src,
  };
});

vi.mock('../lib/store', () => ({
  useStore: () => ({
    state: { ...emptyHomeState(), items: [] },
    addImage: (...args: unknown[]) => addImage(...args),
    setCaption: vi.fn(),
    removeImage: vi.fn(),
  }),
}));

import { PhotoEditor } from './blocks';

const note: KbItem = {
  id: 'kb-lock',
  title: 'Lockbox',
  body: 'Black box.',
  category: 'apartment_access',
  audienceMode: 'auto',
  audience: ['all'],
  images: [],
  createdAt: '2026-01-01T00:00:00.000Z',
};

function jpegFile() {
  return new File(['jpeg-bytes'], 'IMG_2002.jpg', { type: 'image/jpeg' });
}

describe('note photo confirmation', () => {
  beforeEach(() => {
    storeAndUploadPhoto.mockReset();
    addImage.mockReset();
    pushSharedHomeNow.mockReset();
    pushSharedHomeNow.mockResolvedValue(undefined);
    addImage.mockReturnValue('added');
    URL.createObjectURL = () => 'blob:note-preview';
    URL.revokeObjectURL = () => undefined;
    Element.prototype.scrollIntoView = () => undefined;
  });

  afterEach(() => {
    cleanup();
  });

  it('shows Save photo next to the preview and does not persist until it is clicked', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <PhotoEditor item={note} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('note-add-photo'), jpegFile());

    expect(screen.getByTestId('photo-confirm')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(storeAndUploadPhoto).not.toHaveBeenCalled();
    expect(addImage).not.toHaveBeenCalled();
  });

  it('discards a note photo on Cancel without uploading', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <PhotoEditor item={note} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('note-add-photo'), jpegFile());
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByTestId('photo-confirm')).toBeNull();
    expect(storeAndUploadPhoto).not.toHaveBeenCalled();
    expect(addImage).not.toHaveBeenCalled();
  });

  it('saves a note photo only after Save photo is clicked', async () => {
    const user = userEvent.setup();
    storeAndUploadPhoto.mockResolvedValue('storage:home-1/notes/img-1.jpg');
    render(
      <ToastProvider>
        <PhotoEditor item={note} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('note-add-photo'), jpegFile());
    await user.click(screen.getByRole('button', { name: 'Save photo' }));

    await waitFor(() => expect(storeAndUploadPhoto).toHaveBeenCalledTimes(1));
    expect(pushSharedHomeNow).toHaveBeenCalled();
    expect(addImage).toHaveBeenCalledWith('kb-lock', expect.objectContaining({
      src: 'storage:home-1/notes/img-1.jpg',
    }));
    expect(screen.getByText('Photo saved')).toBeTruthy();
  });

  it('shows the shared-home sync error instead of Photo saved when the push fails', async () => {
    const user = userEvent.setup();
    storeAndUploadPhoto.mockResolvedValue('storage:home-1/notes/img-1.jpg');
    pushSharedHomeNow.mockRejectedValue(new Error(PHOTO_SHARE_SYNC_FAILED));
    render(
      <ToastProvider>
        <PhotoEditor item={note} />
      </ToastProvider>,
    );

    await user.upload(screen.getByTestId('note-add-photo'), jpegFile());
    await user.click(screen.getByRole('button', { name: 'Save photo' }));

    await waitFor(() => expect(screen.getByTestId('photo-confirm-error').textContent).toBe(PHOTO_SHARE_SYNC_FAILED));
    expect(screen.queryByText('Photo saved')).toBeNull();
    expect(addImage).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeTruthy();
  });
});
