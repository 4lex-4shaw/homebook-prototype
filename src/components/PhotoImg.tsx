import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { immediateDisplaySrc, resolveDisplaySrc } from '../lib/media';

export function PhotoImg({
  src,
  alt,
  className,
  style,
}: {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [resolved, setResolved] = useState(() => immediateDisplaySrc(src));
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() => (immediateDisplaySrc(src) ? 'ready' : 'loading'));
  const retried = useRef(false);

  useEffect(() => {
    let stop = false;
    retried.current = false;
    const instant = immediateDisplaySrc(src);
    if (instant) {
      setResolved(instant);
      setStatus('ready');
    } else {
      setResolved('');
      setStatus(src ? 'loading' : 'error');
    }
    if (!src) return;
    void resolveDisplaySrc(src).then((url) => {
      if (stop) return;
      if (!url) {
        setResolved('');
        setStatus('error');
        return;
      }
      setResolved(url);
      setStatus('ready');
    }).catch(() => {
      if (!stop) {
        setResolved('');
        setStatus('error');
      }
    });
    return () => {
      stop = true;
    };
  }, [src]);

  if (status === 'error' || !src) {
    return (
      <div className={`photo-fallback${className ? ` ${className}` : ''}`} style={style} role="img" aria-label={alt || 'Photo unavailable'}>
        Photo unavailable
      </div>
    );
  }

  if (status === 'loading' || !resolved) {
    return <div className={`photo-fallback is-loading${className ? ` ${className}` : ''}`} style={style} aria-busy="true" aria-label="Loading photo" />;
  }

  return (
    <img
      className={className}
      style={style}
      src={resolved}
      alt={alt}
      onError={() => {
        if (retried.current) {
          setResolved('');
          setStatus('error');
          return;
        }
        retried.current = true;
        void resolveDisplaySrc(src).then((url) => {
          if (!url) {
            setResolved('');
            setStatus('error');
            return;
          }
          setResolved(url);
          setStatus('ready');
        }).catch(() => {
          setResolved('');
          setStatus('error');
        });
      }}
    />
  );
}
