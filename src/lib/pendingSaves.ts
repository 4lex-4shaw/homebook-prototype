let pending = 0;
const waiters = new Set<() => void>();

export function pendingSaveCount(): number {
  return pending;
}

export function trackPendingSave<T>(work: Promise<T>): Promise<T> {
  pending += 1;
  return work.finally(() => {
    pending = Math.max(0, pending - 1);
    if (pending === 0) {
      for (const waiter of waiters) waiter();
      waiters.clear();
    }
  });
}

export async function waitForPendingSaves(timeoutMs = 5000): Promise<boolean> {
  if (pending === 0) return true;
  await Promise.race([
    new Promise<void>((resolve) => {
      waiters.add(resolve);
    }),
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
  return pending === 0;
}

export function resetPendingSavesForTests(): void {
  pending = 0;
  waiters.clear();
}
