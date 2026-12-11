import { describe, expect, it } from 'vitest';
import { APP_UPDATE_MS, watchAppUpdate } from './appUpdate';

describe('app update checks', () => {
  it('reloads a running app when a new version takes control', () => {
    let onController: () => void = () => undefined;
    const calls: string[] = [];
    watchAppUpdate({
      hadController: true,
      update: async () => {
        calls.push('update');
      },
      reload: () => {
        calls.push('reload');
      },
      listenController: (onChange) => {
        onController = onChange;
      },
      listenVisible: (onVisible) => {
        onVisible();
      },
      interval: (onTick) => {
        onTick();
      },
    });
    expect(calls.filter((call) => call === 'update').length).toBeGreaterThanOrEqual(3);
    onController();
    onController();
    expect(calls.filter((call) => call === 'reload')).toEqual(['reload']);
    expect(APP_UPDATE_MS).toBeGreaterThan(0);
  });

  it('does not reload the first time the app is installed', () => {
    let onController: () => void = () => undefined;
    let reloads = 0;
    watchAppUpdate({
      hadController: false,
      update: async () => undefined,
      reload: () => {
        reloads += 1;
      },
      listenController: (onChange) => {
        onController = onChange;
      },
      listenVisible: () => undefined,
      interval: () => undefined,
    });
    onController();
    expect(reloads).toBe(0);
  });
});
