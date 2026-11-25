/** Test helpers. Not part of the public API and excluded from coverage. */
import type { AssetConfig } from '@twin/shared';
import { buildAssetConfig, type AssetOptions, requireResolved } from './config';
import { resolveAgingParams } from './aging/params';
import { resolveThermalParams } from './thermal/params';
import type { DynamicsParams } from './thermal-aging';

/** Resolved dynamics parameters for a config. Throws if any parameter is blank. */
export function dynamicsParamsFor(cfg: AssetConfig): DynamicsParams {
  return {
    paperType: cfg.paperType,
    thermal: requireResolved(resolveThermalParams(cfg), 'thermal model'),
    aging: requireResolved(resolveAgingParams(cfg), 'aging model'),
  };
}

export function demoDynamicsParams(options: AssetOptions = {}): DynamicsParams {
  return dynamicsParamsFor(buildAssetConfig(options));
}
