import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const artifacts = '/opt/cursor/artifacts';

async function stubSignedInOwner(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const user = { id: 'owner-1', email: 'owner@example.com', user_metadata: { full_name: 'Alex Owner' }, app_metadata: {}, aud: 'authenticated', role: 'authenticated' };
    const session = {
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer',
      user,
    };
    localStorage.setItem('sb-ffhmsxgqzmljpyyidfrz-auth-token', JSON.stringify(session));
    localStorage.setItem('homebook.mode', 'home');
    localStorage.setItem('homebook.home.meta.v1', JSON.stringify({
      key: 'owner-recovery-key',
      homeId: 'home-fulton',
      name: '130 Fulton St',
      address: '130 Fulton St',
      phone: '9175550148',
      profileUpdatedAt: '2026-12-24T12:00:00.000Z',
      tombstones: [],
      role: 'customer',
      isOwner: true,
    }));
    localStorage.setItem('homebook.home.v1', JSON.stringify({
      version: 1, persona: 'customer', activeSpId: '', items: [], threads: [], messages: [], visits: [],
      notifications: [], sentPackets: [], dismissedOffers: [], voiceNotes: [], kbProposals: [],
      providers: [], appointments: [], rooms: [], emergency: [],
      ownerProfile: { name: 'Alex Owner', phone: '9175550148', email: 'owner@example.com', venmo: '', zelle: '', nickname: '130 Fulton St', entryNote: '' },
    }));
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/auth/v1/user')) return json(user);
      if (url.includes('/auth/v1/token')) return json(session);
      if (url.includes('/rpc/my_homes')) {
        return json([
          { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', role: 'customer', is_owner: true, recovery_key: 'owner-recovery-key' },
          { id: 'home-old', name: 'Home', address: '', phone: '', role: 'customer', is_owner: true, recovery_key: 'old-recovery-key' },
        ]);
      }
      if (url.includes('/rpc/home_pull') || url.includes('/rpc/member_pull')) {
        return json({ home: { id: 'home-fulton', name: '130 Fulton St', address: '130 Fulton St', phone: '9175550148', updated_at: '2026-12-24T12:00:00.000Z' }, records: [] });
      }
      if (url.includes('/rpc/home_push') || url.includes('/rpc/member_push')) return json({ ok: true });
      if (url.includes('/rpc/accept_invites')) return json([]);
      if (url.includes('/rpc/home_delete_by_id') || url.includes('/rpc/home_delete') || url.includes('/rpc/leave_home') || url.includes('/rpc/leave_co_owner')) {
        return json({ ok: true });
      }
      if (url.includes('/rest/v1/') || url.includes('/rpc/')) return json([]);
      return original(input, init);
    };
  });
}

test('profile lists account homes and confirms removal by name', async ({ page }, testInfo) => {
  await stubSignedInOwner(page);
  await page.goto('/homebook-prototype/#/profile');
  const homes = page.getByTestId('profile-homes');
  await expect(homes).toBeVisible();
  await expect(homes.getByTestId('profile-home-row')).toHaveCount(2);
  await expect(homes.getByText('130 Fulton St', { exact: true })).toBeVisible();
  await expect(homes.getByText('Home', { exact: true })).toBeVisible();
  mkdirSync(artifacts, { recursive: true });
  if (testInfo.project.name === 'iphone-webkit') {
    await page.screenshot({ path: `${artifacts}/profile_homes_list_iphone.png`, fullPage: true });
  }
  await page.getByTestId('profile-home-remove-home-old').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('profile-home-confirm-copy')).toContainText('permanently deletes Home');
  await expect(page.getByRole('button', { name: 'Keep Home' })).toBeVisible();
  if (testInfo.project.name === 'iphone-webkit') {
    await page.screenshot({ path: `${artifacts}/profile_home_remove_confirm_iphone.png`, fullPage: true });
  }
  await page.getByTestId('profile-home-keep').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('profile-home-row')).toHaveCount(2);
});
