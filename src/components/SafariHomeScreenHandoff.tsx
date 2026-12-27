import { useMemo, useState } from 'react';
import { iosBrowser, iosBrowserLabel, needsSafariHomeScreenHandoff } from '../lib/install';
import {
  COPY_HOMEBOOK_LINK_LABEL,
  COPY_INVITE_FOR_SAFARI_LABEL,
  POST_ACCEPT_SAFARI_STEPS,
  PRE_ACCEPT_SAFARI_NOTE,
  safariHandoffUrl,
} from '../lib/safariHandoff';

export function SafariHomeScreenHandoff({
  phase,
  inviteUrl,
  environment,
  nested = false,
}: {
  phase: 'pre-accept' | 'post-accept';
  inviteUrl?: string;
  environment?: { userAgent?: string; ios?: boolean; standalone?: boolean; native?: boolean };
  nested?: boolean;
}) {
// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — UI asks the user to reopen Homebook in Safari because browser storage will not follow them into the PWA. Native app should remove this handoff.
  const show = needsSafariHomeScreenHandoff(environment);
  const href = inviteUrl ?? (typeof window === 'undefined' ? '' : window.location.href);
  const url = useMemo(() => safariHandoffUrl(phase, href), [href, phase]);
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState(false);
  const browser = iosBrowser(environment?.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent));
  const browserName = iosBrowserLabel(browser);

  if (!show) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFallback(false);
    } catch {
      setCopied(false);
      setFallback(true);
    }
  };

  return (
    <section className={nested ? 'stack' : 'card stack'} data-testid={phase === 'pre-accept' ? 'safari-handoff-pre' : 'safari-handoff-post'}>
      <p className="kicker">Open in Safari</p>
      <h2 style={{ margin: 0 }}>
        {phase === 'pre-accept' ? 'Continue this invite in Safari' : 'Add Homebook from Safari'}
      </h2>
      <p className="muted" style={{ margin: 0 }}>
        {phase === 'pre-accept'
          ? PRE_ACCEPT_SAFARI_NOTE
          : `This invite was finished in ${browserName}. Safari needs the clean Homebook link, not the used invite address.`}
      </p>
      {phase === 'post-accept' ? (
        <ol className="install-steps">
          {POST_ACCEPT_SAFARI_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : (
        <ol className="install-steps">
          <li>Tap {COPY_INVITE_FOR_SAFARI_LABEL}.</li>
          <li>Open Safari and paste the link into the address bar.</li>
          <li>Finish joining in Safari, then add Homebook to the Home Screen.</li>
        </ol>
      )}
      <button
        type="button"
        className="btn"
        data-testid={phase === 'pre-accept' ? 'copy-invite-for-safari' : 'copy-homebook-link'}
        onClick={() => void copy()}
      >
        {copied ? 'Copied!' : phase === 'pre-accept' ? COPY_INVITE_FOR_SAFARI_LABEL : COPY_HOMEBOOK_LINK_LABEL}
      </button>
      {fallback ? (
        <label className="field">
          <span className="field-label">Copy this link</span>
          <input
            readOnly
            value={url}
            data-testid="safari-handoff-url"
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      ) : null}
    </section>
  );
}
