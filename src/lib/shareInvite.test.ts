import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { shareInvite, smsHref } from './shareInvite';

describe('invite share links', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('formats iOS and Android SMS links without a malformed query string', () => {
    expect(smsHref('917-555-0100', 'Open Homebook', true)).toBe('sms:9175550100&body=Open%20Homebook');
    expect(smsHref('(917) 555-0100', 'Open Homebook', false)).toBe('sms:9175550100?body=Open%20Homebook');
    expect(smsHref('917-555-0100', 'Open Homebook', true)).not.toContain('?&body=');
  });

  it('copies the invite text when the share sheet is unavailable', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('window', { Capacitor: undefined });
    await expect(shareInvite({
      title: 'Homebook invite',
      text: 'Maria, Chelsea apartment invited you.',
      url: 'https://example.test/#/invite/abc',
    })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith('Maria, Chelsea apartment invited you.\nhttps://example.test/#/invite/abc');
  });

  it('keeps MagicInviteSheet on the live magic-invite path', () => {
    const sheet = readFileSync(new URL('../components/MagicInviteSheet.tsx', import.meta.url), 'utf8');
    const remote = readFileSync(new URL('./inviteRemote.ts', import.meta.url), 'utf8');
    expect(sheet).toContain('createLiveMagicInvite');
    expect(sheet).toContain('ShareActions');
    expect(sheet).toContain('InviteSmsNotice');
    expect(remote).toContain("functions.invoke('magic-invite'");
    expect(remote).toContain("rpc('open_magic_invite'");
    expect(remote).toContain("channel: input.contact.includes('@') ? 'email' : 'sms'");
  });
});
