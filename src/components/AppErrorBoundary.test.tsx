/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

function Boom(): never {
  throw new Error('owner home exploded');
}

describe('AppErrorBoundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows a recovery screen instead of a blank page when render throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <AppErrorBoundary>
        <Boom />
      </AppErrorBoundary>,
    );
    expect(screen.getByTestId('app-error-boundary')).toBeTruthy();
    expect(screen.getByTestId('app-error-message').textContent).toContain('owner home exploded');
    expect(screen.getByTestId('app-error-reload')).toBeTruthy();
    expect(screen.getByTestId('app-error-clear-cache')).toBeTruthy();
  });
});
