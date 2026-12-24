import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useHousehold } from '../lib/householdContext';
import { notificationsFor, useStore } from '../lib/store';
import { providerById } from '../data/load';
import { PhotoImg } from './PhotoImg';
import { usableHouseholdPhoto } from '../lib/photoUpload';

export function homeDisplayName(demo: boolean, name: string): string {
  if (demo) return 'Chelsea Apt 4B';
  return name || 'Home';
}

export function HomeTopBar({ role }: { role?: string }) {
  const { demo, name } = useHousehold();
  const { state } = useStore();
  const unread = notificationsFor(state).filter((note) => !note.read).length;
  const provider = providerById(state.activeSpId);
  const label = role ?? (state.persona === 'provider' ? `${provider?.name.split(' ')[0] ?? 'Provider'} · Provider` : 'Owner');
  const profileTo = state.persona === 'provider' ? '/sp/profile' : '/profile';
  const initial = (state.persona === 'provider' ? provider?.name : state.ownerProfile?.name || 'A')?.slice(0, 1) || 'A';
  return (
    <div className="v3-homebar">
      <div className="person">
        <span className="home-mark" aria-hidden>⌂</span>
        <div>
          <strong>{homeDisplayName(demo, name)}</strong>
          <div className="faint">{label}</div>
        </div>
      </div>
      <div className="v3-homebar-actions">
        <Link to="/notifications" className="icon-btn" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
          <span aria-hidden>🔔</span>
          {unread > 0 ? <span className="badge">{unread}</span> : null}
        </Link>
        <Link to={profileTo} className="v3-avatar" aria-label="Profile">{initial}</Link>
      </div>
    </div>
  );
}

export function ScreenHeader({
  title,
  sub,
  backTo,
  right,
}: {
  title: string;
  sub?: string;
  backTo?: string;
  right?: ReactNode;
}) {
  return (
    <header className="v3-screenhead">
      {backTo ? <Link to={backTo} className="v3-back" aria-label="Back">← Back</Link> : null}
      <div className="v3-screenhead-row">
        <div>
          <h1 className="v3-title">{title}</h1>
          {sub ? <p className="v3-sub">{sub}</p> : null}
        </div>
        {right ? <div className="v3-screenhead-right">{right}</div> : null}
      </div>
    </header>
  );
}

export function PhotoAvatar({
  name,
  tone = 'sage',
  src,
  emoji,
  size,
  camera,
}: {
  name: string;
  tone?: 'sage' | 'warn' | 'muted' | 'blue' | 'pink' | 'plain';
  src?: string;
  emoji?: string;
  size?: number;
  camera?: boolean;
}) {
  const initial = name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
  const style = size ? { width: size, height: size, fontSize: Math.round(size * 0.46) } : undefined;
  const photoSrc = usableHouseholdPhoto(src);
  const localPhoto = Boolean(photoSrc && (photoSrc.startsWith('/') || photoSrc.includes('/avatars/')));
  const face = photoSrc ? (
    <span className={`v3-photo-avatar tone-${tone}`} style={style} aria-hidden>
      {localPhoto ? <img src={photoSrc} alt="" /> : <PhotoImg src={photoSrc} alt="" />}
    </span>
  ) : (
    <span className={`v3-photo-avatar tone-${tone}`} style={style} aria-hidden>{emoji || initial}</span>
  );
  if (!camera) return face;
  return (
    <span className="v3-avatar-wrap">
      {face}
      <span className="v3-avatar-cam" aria-hidden>📷</span>
    </span>
  );
}

export const DEMO_PROVIDER_PHOTOS: Record<string, { emoji: string; tone: 'sage' | 'warn' | 'muted' | 'blue' }> = {
  'sp-maria': { emoji: '👩🏽', tone: 'sage' },
  'sp-jordan': { emoji: '🧑🏾', tone: 'warn' },
  'sp-lena': { emoji: '👩🏼', tone: 'blue' },
  'sp-sam': { emoji: '👨🏿', tone: 'muted' },
};
