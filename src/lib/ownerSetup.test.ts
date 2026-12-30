import { describe, expect, it } from 'vitest';
import { rememberOwnerSetupPending, ownerSetupHeld, shouldRouteToOwnerHomeCreation } from './ownerSetup';

describe('owner setup routing', () => {
  it('routes a saved provider home back to owner home creation while setup is pending', () => {
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'home' })).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'choose' })).toBe(true);
    expect(shouldRouteToOwnerHomeCreation({ pending: false, mode: 'home' })).toBe(false);
    expect(shouldRouteToOwnerHomeCreation({ pending: true, mode: 'demo', demo: true })).toBe(false);
  });

  it('holds role resume while owner setup is pending', () => {
    rememberOwnerSetupPending(true);
    expect(ownerSetupHeld()).toBe(true);
    rememberOwnerSetupPending(false);
    expect(ownerSetupHeld()).toBe(false);
  });
});
