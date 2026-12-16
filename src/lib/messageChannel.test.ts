import { describe, expect, it } from 'vitest';
import { openMessageChannel } from './messageChannel';

describe('message channel', () => {
  it('sets the user token before subscribing with the home filter', async () => {
    const order: string[] = [];
    const opened = await openMessageChannel({
      homeId: '6fbce9f4-cd47-4b01-89c5-7fb9aaa24ab7',
      accessToken: 'user-jwt',
      setAuth: async (token) => {
        order.push(`auth:${token}`);
      },
      onInsert: () => undefined,
      listen: (filter) => {
        order.push(`listen:${filter}`);
        return { unsubscribe() { order.push('off'); } };
      },
    });
    expect(order).toEqual([
      'auth:user-jwt',
      'listen:home_id=eq.6fbce9f4-cd47-4b01-89c5-7fb9aaa24ab7',
    ]);
    opened?.unsubscribe();
    expect(order.at(-1)).toBe('off');
  });

  it('does not subscribe when there is no user token', async () => {
    let listened = false;
    const opened = await openMessageChannel({
      homeId: 'home',
      accessToken: '',
      setAuth: async () => {
        throw new Error('should not set auth');
      },
      onInsert: () => undefined,
      listen: () => {
        listened = true;
        return { unsubscribe() {} };
      },
    });
    expect(opened).toBeNull();
    expect(listened).toBe(false);
  });
});
