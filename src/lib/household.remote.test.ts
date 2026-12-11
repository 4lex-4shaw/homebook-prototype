import { describe, expect, it } from 'vitest';
import { confirmationCreate, confirmationPreview, confirmationStatus, confirmationYes } from './confirmVisit';
import { customerInvite } from './inviteProfile';
import { generateHouseholdKey } from './household';
import { homeCreate, homeDelete, homePull, homePush } from './householdRemote';

const url = import.meta.env.VITE_SUPABASE_URL || 'https://ffhmsxgqzmljpyyidfrz.supabase.co';
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_VDV1Z0dzp61OWG22ZtZNeg_xhTWHFbx';

describe('household isolation', () => {
  it('stops one recovery key from reading another home', async () => {
    const keyA = generateHouseholdKey();
    const keyB = generateHouseholdKey();
    const now = new Date().toISOString();
    try {
      const homeA = await homeCreate(keyA, 'Iso A', '1 A St');
      const homeB = await homeCreate(keyB, 'Iso B', '2 B St');
      expect(homeA.id).not.toBe(homeB.id);
      await homePush(
        keyA,
        [
          {
            kind: 'note',
            id: 'note-secret',
            payload: { title: 'Secret A' },
            updated_at: now,
            deleted_at: null,
          },
        ],
        null,
      );
      await homePush(
        keyB,
        [
          {
            kind: 'note',
            id: 'note-b',
            payload: { title: 'Note B' },
            updated_at: now,
            deleted_at: null,
          },
        ],
        null,
      );
      const pulledB = await homePull(keyB);
      const pulledA = await homePull(keyA);
      expect(pulledB.records.map((row) => row.id)).toEqual(['note-b']);
      expect(pulledA.records.map((row) => row.id)).toEqual(['note-secret']);
      expect(pulledB.home.id).toBe(homeB.id);
      await expect(homePull(generateHouseholdKey())).rejects.toThrow(/doesn’t match/);
      const table = await fetch(`${url}/rest/v1/homes`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
      });
      expect(table.status).toBeGreaterThanOrEqual(400);
      const second = await homeCreate(keyA, 'Changed name', 'Changed address');
      expect(second.id).toBe(homeA.id);
      expect(second.name).toBe('Iso A');
    } finally {
      await homeDelete(keyA).catch(() => undefined);
      await homeDelete(keyB).catch(() => undefined);
    }
  }, 30_000);

  it('books a visit only after the provider token is answered YES', async () => {
    const keyA = generateHouseholdKey();
    const keyB = generateHouseholdKey();
    const token = generateHouseholdKey();
    try {
      await homeCreate(keyA, 'Yes A', '1 Yes St');
      await homeCreate(keyB, 'Yes B', '2 Yes St');
      const profile = customerInvite({
        name: 'Alex Chen',
        homeName: 'Riverside',
        address: '12 Oak',
        phone: '212-555-0101',
        invitedBy: 'Jordan Hale',
      });
      await confirmationCreate(keyA, token, 'visit-yes', 'Tap the link below to confirm a Cleaner appointment.', profile);
      expect(await confirmationStatus(keyB, token)).toBe('missing');
      expect(await confirmationStatus(keyA, token)).toBe('pending');
      const preview = await confirmationPreview(token);
      expect(preview?.status).toBe('pending');
      expect(preview?.profile).toBeNull();
      expect(await confirmationPreview(generateHouseholdKey())).toBeNull();
      const answered = await confirmationYes(token);
      expect(answered?.status).toBe('yes');
      expect(answered?.profile?.name).toBe('Alex Chen');
      expect(answered?.profile?.address).toBe('12 Oak');
      expect(answered?.profile?.role).toBe('customer');
      expect(await confirmationStatus(keyA, token)).toBe('yes');
      expect(await confirmationStatus(keyB, token)).toBe('missing');
    } finally {
      await homeDelete(keyA).catch(() => undefined);
      await homeDelete(keyB).catch(() => undefined);
    }
  }, 30_000);
});
