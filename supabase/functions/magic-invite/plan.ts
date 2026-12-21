// Pure planning for the magic-invite function. No Deno or service-role access.

export interface MagicInviteRequest {
  homeId?: string;
  helperName?: string;
  name?: string;
  role?: string;
  kind?: string;
  language?: string;
  contact?: string;
  spId?: string | null;
}

export interface MagicInviteCall {
  rpc: 'invite_co_owner' | 'create_magic_invite';
  args: Record<string, string | null>;
}

function normalizeRole(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function isCoOwnerInvite(body: MagicInviteRequest): boolean {
  const role = normalizeRole(body.role);
  const kind = normalizeRole(body.kind);
  return role === 'co_owner' || kind === 'co_owner';
}

export function magicInviteCall(body: MagicInviteRequest): MagicInviteCall {
  const contact = (body.contact ?? '').trim();
  const homeId = (body.homeId ?? '').trim();
  if (isCoOwnerInvite(body)) {
    const name = (body.helperName || body.name || 'Co-owner').trim() || 'Co-owner';
    return {
      rpc: 'invite_co_owner',
      args: {
        p_home_id: homeId,
        p_email: contact,
        p_name: name,
      },
    };
  }
  return {
    rpc: 'create_magic_invite',
    args: {
      p_home_id: homeId,
      p_helper_name: body.helperName ?? '',
      p_role_label: body.role ?? '',
      p_language: body.language ?? 'en',
      p_contact: contact,
      p_sp_id: body.spId ? body.spId : null,
    },
  };
}

export function inviteEmailAddress(contact: string): string | null {
  const trimmed = contact.trim().toLowerCase();
  if (!trimmed.includes('@')) return null;
  return trimmed;
}
