import { GAS_KEYS, type TwinCoreApi } from '@twin/shared';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Twin } from './index';

describe('twin-core workspace', () => {
  it('can import contracts from @twin/shared', () => {
    expect(GAS_KEYS).toContain('C2H2');
  });

  it('exposes the contract types for the modules to implement', () => {
    expectTypeOf<TwinCoreApi['createTwin']>().returns.toEqualTypeOf<Twin>();
    expectTypeOf<Twin>().toHaveProperty('step');
    expectTypeOf<Twin>().toHaveProperty('snapshot');
  });
});
