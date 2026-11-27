/**
 * @twin/twin-core: the physics of the transformer twin.
 *
 * Rules (build plan section 2.4): pure functions and serialisable state, no I/O,
 * no wall clock, no randomness, no hardcoded parameters outside `config`.
 *
 * W1 (thermal, aging, config) is in. W2 to W4 add their modules under `src/<module>`
 * and export them from here. The public API they implement is `TwinCoreApi` in
 * `@twin/shared`.
 */
export type { Twin, TwinCoreApi } from '@twin/shared';

export * from './config';
export * from './thermal';
export * from './aging';
export * from './thermal-aging';
export * from './dga';
export * from './pd';
export * from './health';
export * from './forecast';
export * from './explain';
export * from './alerts';
export * from './twin';
