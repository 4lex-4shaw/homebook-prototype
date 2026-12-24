import { describe, expect, it } from 'vitest';
import { claimedInviteHome, forgetClaimedInvite, inviteJustJoined, joinInviteOnce, markInviteJoined, rememberClaimedInvite } from './inviteJoin';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

describe('invite joins', () => {
  it('shares one join between copies of the invite page', async () => {
    let joins = 0;
    let finish = () => {};
    const join = () => {
      joins += 1;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    };
    const first = joinInviteOnce('token-a', join);
    const second = joinInviteOnce('token-a', join);
    expect(second).toBe(first);
    finish();
    await first;
    expect(joins).toBe(1);
  });

  it('allows a retry after a failed join', async () => {
    await expect(joinInviteOnce('token-b', () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    let joined = false;
    await joinInviteOnce('token-b', async () => {
      joined = true;
    });
    expect(joined).toBe(true);
  });

  it('remembers which home an invite opened, per invite', () => {
    const storage = memoryStorage();
    expect(claimedInviteHome('token-a', storage)).toBe('');
    rememberClaimedInvite('token-a', 'home-1', storage);
    rememberClaimedInvite('token-b', 'home-2', storage);
    expect(claimedInviteHome('token-a', storage)).toBe('home-1');
    expect(claimedInviteHome('token-b', storage)).toBe('home-2');
    forgetClaimedInvite('token-a', storage);
    expect(claimedInviteHome('token-a', storage)).toBe('');
    expect(claimedInviteHome('token-b', storage)).toBe('home-2');
  });

  it('marks only the invite joined on this page', () => {
    markInviteJoined('token-a');
    expect(inviteJustJoined('token-a')).toBe(true);
    expect(inviteJustJoined('token-b')).toBe(false);
    markInviteJoined('');
    expect(inviteJustJoined('')).toBe(false);
  });
});
