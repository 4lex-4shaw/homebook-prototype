/** @vitest-environment jsdom */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/media', async () => {
  const actual = await vi.importActual<typeof import('../lib/media')>('../lib/media');
  return {
    ...actual,
    immediateDisplaySrc: () => '',
    resolveDisplaySrc: async (src: string) => (src.startsWith('storage:') ? 'blob:shared-home-photo' : ''),
  };
});

import { PhotoImg } from './PhotoImg';

describe('shared storage photos', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders a storage photo for a co-owner or helper instead of a raw storage id', async () => {
    render(<PhotoImg src="storage:home-1/rooms/room-kitchen.jpg" alt="Kitchen" />);
    const photo = await waitFor(() => screen.getByRole('img', { name: 'Kitchen' }));
    expect(photo.getAttribute('src')).toBe('blob:shared-home-photo');
    expect(photo.getAttribute('src')).not.toMatch(/^storage:/);
  });
});
