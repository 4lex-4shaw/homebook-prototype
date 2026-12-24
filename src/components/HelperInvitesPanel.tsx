import { useEffect, useState } from 'react';
import { type HelperInviteRow } from '../lib/coOwner';
import { listOpenHelperInvites } from '../lib/helperInviteStatus';
import { inviteContactLabel, pendingInviteLabel } from '../lib/inviteSms';
import { inviteIsOpen, readMagicInvites } from '../lib/magicInvite';

function pendingDemoHelpers(): HelperInviteRow[] {
  return readMagicInvites()
    .filter((invite) => invite.role !== 'co_owner' && !invite.acceptedAt && inviteIsOpen(invite) && !invite.token.startsWith('demo-helper-'))
    .map((invite) => ({
      id: invite.token,
      name: invite.helperName,
      contact: invite.contact,
      role: invite.role,
      createdAt: invite.createdAt,
    }));
}

export function HelperInvitesPanel({ demo, refreshKey = 0 }: { demo: boolean; refreshKey?: number }) {
  const [rows, setRows] = useState<HelperInviteRow[]>(() => (demo ? pendingDemoHelpers() : []));

  useEffect(() => {
    if (demo) {
      setRows(pendingDemoHelpers());
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void listOpenHelperInvites()
        .then((live) => {
          if (!cancelled) setRows(live);
        })
        .catch(() => {
          if (!cancelled) setRows([]);
        });
    };
    refresh();
    const onFocus = () => refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [demo, refreshKey]);

  if (rows.length === 0) return null;

  return (
    <section className="card stack" data-testid="helper-invites-panel">
      <h2 style={{ margin: 0 }}>Pending helper invites</h2>
      {rows.map((row) => (
        <div key={row.id} className="split" data-testid="helper-invite-pending-row">
          <div>
            <strong>{row.name}</strong>
            <div className="muted">{inviteContactLabel(row.contact)} · {row.role} · {pendingInviteLabel(row.contact)}</div>
          </div>
        </div>
      ))}
    </section>
  );
}
