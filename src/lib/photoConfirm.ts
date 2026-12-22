import { DEFAULT_HOME_ROOM_ID, DEFAULT_HOME_ROOM_LABEL } from './myHome';
import type { RoomGuide } from './rooms';

export const SAVE_PHOTO_LABEL = 'Save photo';
export const CANCEL_PHOTO_LABEL = 'Cancel';
export const SAVING_PHOTO_LABEL = 'Saving…';
export const SAVE_NOTE_LABEL = 'Save note';

export interface PhotoRoomChoice {
  id: string;
  label: string;
}

/** Rooms the confirm card can file a photo under. Empty homes default to My home. */
export function confirmRoomChoices(rooms: RoomGuide[]): PhotoRoomChoice[] {
  if (!rooms.length) return [{ id: DEFAULT_HOME_ROOM_ID, label: DEFAULT_HOME_ROOM_LABEL }];
  return rooms.map((room) => ({ id: room.id, label: room.label }));
}

export function defaultConfirmRoomId(rooms: RoomGuide[], selectedRoomId?: string): string {
  if (selectedRoomId && rooms.some((room) => room.id === selectedRoomId)) return selectedRoomId;
  if (rooms[0]) return rooms[0].id;
  return DEFAULT_HOME_ROOM_ID;
}

export function previewObjectUrl(file: File): string {
  return URL.createObjectURL(file);
}

export function revokePreviewUrl(url: string | undefined): void {
  if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
}
