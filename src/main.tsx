import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/manrope/400.css';
import App from './App';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { selfCheck } from './lib/selfcheck';
import { watchKeyboard } from './lib/keyboard';
import { pinBottomNav } from './lib/pinBottomNav';
import { watchTaps } from './lib/tap';
import { startAppFreshness } from './lib/appUpdate';
import { watchInstall } from './lib/install';
import { completeAuthRedirect } from './lib/supabaseClient';
import { clearStaleDeletedUserSession } from './lib/staleSession';
import { watchNativeRestore } from './lib/nativeRestore';
import { clearLegacyVaultLockSettings } from './lib/vault';
import './styles.css';

clearLegacyVaultLockSettings();

void watchNativeRestore((next) => {
  window.location.hash = next === 'reset' ? '#/reset-password' : '#/';
});

watchKeyboard();
pinBottomNav();
watchTaps();
watchInstall();

startAppFreshness({
  baseUrl: import.meta.env.BASE_URL,
  currentBuildId: __APP_BUILD_ID__,
  isProd: import.meta.env.PROD,
});

const root = document.getElementById('root');
const problem = selfCheck();

if (!root) {
  throw new Error('Missing #root');
} else if (problem) {
  const pre = document.createElement('pre');
  pre.textContent = problem;
  pre.style.padding = '24px';
  root.append(pre);
} else {
  let mounted = false;
  const mount = () => {
    if (mounted) return;
    mounted = true;
    createRoot(root).render(
      <StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </StrictMode>,
    );
  };
  const bootTimeout = window.setTimeout(mount, 8000);
  void completeAuthRedirect()
    .then(() => clearStaleDeletedUserSession())
    .finally(() => {
      window.clearTimeout(bootTimeout);
      mount();
    });
}
