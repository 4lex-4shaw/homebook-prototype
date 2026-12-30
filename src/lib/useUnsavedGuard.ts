import { useEffect } from 'react';

/** Asks before a link or a page close drops unsaved work. An empty message turns it off. */
export function useUnsavedGuard(message: string, allowedHref = '') {
  useEffect(() => {
    if (!message) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = message;
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement | null)?.closest('a');
      if (!link) return;
      const href = link.getAttribute('href') ?? '';
      if (!href || (allowedHref && href.startsWith(allowedHref))) return;
      if (!window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onLeave);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onLeave);
      document.removeEventListener('click', onClick, true);
    };
  }, [message, allowedHref]);
}
