export const APP_UPDATE_MS = 15 * 60 * 1000;

export interface AppUpdateHooks {
  hadController: boolean;
  update: () => Promise<unknown>;
  reload: () => void;
  listenController: (onChange: () => void) => void;
  listenVisible: (onVisible: () => void) => void;
  interval: (onTick: () => void, ms: number) => void;
}

/** Check for a new app build on open, on return, and while the page stays open. Reload only when a running copy is replaced. */
export function watchAppUpdate(hooks: AppUpdateHooks): void {
  if (hooks.hadController) {
    let reloading = false;
    hooks.listenController(() => {
      if (reloading) return;
      reloading = true;
      hooks.reload();
    });
  }
  const check = () => {
    void hooks.update().catch(() => undefined);
  };
  check();
  hooks.listenVisible(check);
  hooks.interval(check, APP_UPDATE_MS);
}
