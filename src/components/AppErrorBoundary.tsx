import { Component, type ErrorInfo, type ReactNode } from 'react';
import { clearAllBrowserCaches, unregisterAllServiceWorkers } from '../lib/appUpdate';
import { clearHomeCache } from '../lib/householdCache';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

async function recoverApp(resetHomeCache: boolean): Promise<void> {
  try {
    if (resetHomeCache) clearHomeCache();
  } catch {
    /* Keep going so a locked store cannot trap the recovery screen. */
  }
  try {
    await clearAllBrowserCaches();
    await unregisterAllServiceWorkers();
  } catch {
    /* Reload anyway. */
  }
  const url = new URL(window.location.href);
  url.searchParams.set('__v', `recover-${Date.now().toString(36)}`);
  window.location.replace(url.toString());
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Homebook render failed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const message = this.state.error.message || 'Homebook could not open this screen.';
    return (
      <main
        data-testid="app-error-boundary"
        style={{
          minHeight: '100dvh',
          padding: '32px 20px',
          background: '#F7F6F1',
          color: '#111312',
          fontFamily: '"Plus Jakarta Sans", "Segoe UI", sans-serif',
        }}
      >
        <section
          style={{
            maxWidth: 420,
            margin: '0 auto',
            background: '#fff',
            borderRadius: 18,
            padding: 20,
            boxShadow: '0 12px 32px rgba(28, 24, 18, 0.06)',
          }}
        >
          <p style={{ margin: 0, color: '#165B33', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', fontSize: 12 }}>
            Homebook
          </p>
          <h1 style={{ margin: '8px 0 12px', fontSize: 28, lineHeight: 1.15 }}>This screen could not open</h1>
          <p style={{ margin: '0 0 16px', color: '#444A46' }}>
            The home is still saved. Reload, or clear the cached app files if this phone is holding an old copy after an update.
          </p>
          <pre
            data-testid="app-error-message"
            style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              background: '#F7F6F1',
              padding: 12,
              borderRadius: 12,
              fontSize: 13,
            }}
          >
            {message}
          </pre>
          <div style={{ display: 'grid', gap: 10, marginTop: 16 }}>
            <button
              type="button"
              className="btn"
              data-testid="app-error-reload"
              onClick={() => window.location.reload()}
              style={{ minHeight: 44, border: 0, borderRadius: 12, background: '#165B33', color: '#fff', fontWeight: 700 }}
            >
              Reload
            </button>
            <button
              type="button"
              data-testid="app-error-clear-cache"
              onClick={() => void recoverApp(false)}
              style={{ minHeight: 44, border: '1px solid #C6E2D1', borderRadius: 12, background: '#E6F3EC', color: '#0E3B23', fontWeight: 700 }}
            >
              Clear cached app files
            </button>
            <button
              type="button"
              data-testid="app-error-reset-home"
              onClick={() => void recoverApp(true)}
              style={{ minHeight: 44, border: '1px solid #E2DFD6', borderRadius: 12, background: '#fff', color: '#111312', fontWeight: 700 }}
            >
              Clear this phone’s home cache
            </button>
          </div>
        </section>
      </main>
    );
  }
}
