import { describe, expect, it } from 'vitest';
import { confirmRoomChoices, defaultConfirmRoomId } from './photoConfirm';
import { DEFAULT_HOME_ROOM_ID, DEFAULT_HOME_ROOM_LABEL } from './myHome';
import type { RoomGuide } from './rooms';

const kitchen: RoomGuide = {
  id: 'kitchen',
  label: 'Kitchen',
  category: 'kitchen',
  photo: '',
  blurb: '',
  hotspots: [],
};

describe('photo confirm defaults', () => {
  it('defaults an empty home to My home', () => {
    expect(confirmRoomChoices([])).toEqual([{ id: DEFAULT_HOME_ROOM_ID, label: DEFAULT_HOME_ROOM_LABEL }]);
    expect(defaultConfirmRoomId([])).toBe(DEFAULT_HOME_ROOM_ID);
  });

  it('defaults to the selected room when one exists', () => {
    expect(defaultConfirmRoomId([kitchen], 'kitchen')).toBe('kitchen');
    expect(confirmRoomChoices([kitchen])).toEqual([{ id: 'kitchen', label: 'Kitchen' }]);
  });
});
