import { profileForPush } from './customerPhone';
import { readMeta, readMode } from './householdCache';
import { privacyPushBatches, recordsFromState } from './household';
import { homePush, memberPush } from './householdRemote';
import { isStorageSrc } from './media';
import type { State } from './types';

export const PHOTO_SHARE_SYNC_FAILED =
  "Couldn't sync photo to your shared home. Check connection and try again.";

/** True when this phone is inside a live home that other people can open. */
export function liveSharedHome(): boolean {
  return readMode() === 'home' && Boolean(readMeta());
}

export function requireCloudPhotoSrc(src: string): string {
  if (!liveSharedHome()) return src;
  if (!readMeta()?.homeId || !isStorageSrc(src)) throw new Error(PHOTO_SHARE_SYNC_FAILED);
  return src;
}

export function sharedPhotoError(caught: unknown): string {
  if (caught instanceof Error && /not a photo|could not read/i.test(caught.message)) return caught.message;
  if (liveSharedHome()) return PHOTO_SHARE_SYNC_FAILED;
  return caught instanceof Error ? caught.message : PHOTO_SHARE_SYNC_FAILED;
}

/** Push the household file now so co-owners and helpers can load the photo. */
export async function pushSharedHomeNow(state: State): Promise<void> {
  if (!liveSharedHome()) return;
  const meta = readMeta();
  if (!meta?.homeId) throw new Error(PHOTO_SHARE_SYNC_FAILED);
  const now = new Date().toISOString();
  const built = recordsFromState(state, meta.tombstones ?? [], now);
  try {
    if (meta.role === 'provider') throw new Error(PHOTO_SHARE_SYNC_FAILED);
    if (meta.role === 'co_owner' || meta.isOwner === false) {
      await memberPush(meta.homeId, built.records, profileForPush({
        name: meta.name,
        address: meta.address,
        phone: meta.phone,
        updated_at: meta.profileUpdatedAt || now,
      }));
      return;
    }
    if (!meta.key) throw new Error(PHOTO_SHARE_SYNC_FAILED);
    for (const chunk of privacyPushBatches(built.records)) {
      await homePush(meta.key, chunk, profileForPush({
        name: meta.name,
        address: meta.address,
        phone: meta.phone,
        updated_at: meta.profileUpdatedAt || now,
      }));
    }
  } catch (caught) {
    if (caught instanceof Error && caught.message === PHOTO_SHARE_SYNC_FAILED) throw caught;
    throw new Error(PHOTO_SHARE_SYNC_FAILED);
  }
}
