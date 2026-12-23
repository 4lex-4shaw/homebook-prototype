import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

export function SignedOutFrame({ children }: { children: ReactNode }) {
  return (
    <div className="app app-customer signed-out-app">
      <main className="signed-out-main">{children}</main>
      <BottomNav signedOut />
    </div>
  );
}
