import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/fraunces/500.css';
import '@fontsource/fraunces/600.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import 'leaflet/dist/leaflet.css';
import App from './App';
import { selfCheck } from './lib/selfcheck';
import { watchKeyboard } from './lib/keyboard';
import { watchTaps } from './lib/tap';
import { watchInstall } from './lib/install';
import { completeAuthRedirect } from './lib/supabaseClient';
import './styles.css';

void completeAuthRedirect();
watchKeyboard();
watchTaps();
watchInstall();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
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
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
