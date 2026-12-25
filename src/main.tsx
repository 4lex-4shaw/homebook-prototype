import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/newsreader/500.css';
import '@fontsource/manrope/400.css';
import App from './App';
import { selfCheck } from './lib/selfcheck';
import { watchKeyboard } from './lib/keyboard';
import { pinBottomNav } from './lib/pinBottomNav';
import { watchTaps } from './lib/tap';
import { watchAppUpdate } from './lib/appUpdate';
import { watchInstall } from './lib/install';
import { completeAuthRedirect } from './lib/supabaseClient';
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

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then((registration) => {
        watchAppUpdate({
          hadController,
          update: () => registration.update(),
          reload: () => window.location.reload(),
          listenController: (onChange) => navigator.serviceWorker.addEventListener('controllerchange', onChange),
          listenVisible: (onVisible) => {
            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') onVisible();
            });
            window.addEventListener('focus', onVisible);
          },
          interval: (onTick, ms) => {
            window.setInterval(onTick, ms);
          },
        });
      })
      .catch(() => undefined);
  });
}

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
  void completeAuthRedirect().finally(() => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
