/**
 * Helpers for sourced configuration (build plan principle 5 and section 6).
 *
 * Every parameter is `{ value, unit?, source, tag }`. A blank cell in the spec is
 * `value: null` and is called "unavailable": nothing downstream may guess it.
 */
import {
  type AssetConfig,
  type ConfigParam,
  isUnavailable,
  UnavailableParameterError,
  ValidationError,
} from '@twin/shared';

/** A value read from a source that was opened (spec tags check-mark and double check-mark). */
export function verified(value: number, source: string, unit?: string): ConfigParam {
  return unit === undefined
    ? { value, source, tag: 'verified' }
    : { value, unit, source, tag: 'verified' };
}

/** An assumption or design choice made by this project (spec tag diamond). */
export function ours(value: number | string | boolean, source: string, unit?: string): ConfigParam {
  return unit === undefined ? { value, source, tag: 'ours' } : { value, unit, source, tag: 'ours' };
}

/**
 * A blank spec cell: not confirmed in a source that was opened. The tag is `ours`
 * only because the schema requires one; there is no value to attribute.
 */
export function unavailable(source: string): ConfigParam {
  return { value: null, source, tag: 'ours' };
}

/** Outcome of reading parameters: either all values, or the list of blanks. */
export type Resolved<T> =
  { ok: true; value: T; flags: string[] } | { ok: false; missing: string[]; flags: string[] };

export interface NumberSpec {
  /** Key in `AssetConfig.params`. */
  key: string;
  /** Smallest allowed value. */
  min?: number;
  /** When true the value must be strictly greater than `min`. */
  exclusiveMin?: boolean;
}

/**
 * Reads numeric parameters by name. A blank (`null`) or absent parameter is reported
 * in `missing` with the flag `<key>.unavailable`; it never becomes zero. A parameter
 * that is present but not a finite number, or is out of range, is a configuration
 * error and throws `ValidationError`.
 */
export function resolveNumbers<N extends string>(
  cfg: AssetConfig,
  specs: Record<N, NumberSpec>,
): Resolved<Record<N, number>> {
  const value = {} as Record<N, number>;
  const missing: string[] = [];

  for (const name of Object.keys(specs) as N[]) {
    const spec = specs[name];
    const param = cfg.params[spec.key];
    if (param === undefined || isUnavailable(param)) {
      missing.push(spec.key);
      continue;
    }
    const v = param.value;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new ValidationError(`Parameter ${spec.key} must be a finite number`, { key: spec.key });
    }
    if (spec.min !== undefined && (spec.exclusiveMin ? v <= spec.min : v < spec.min)) {
      const bound = spec.exclusiveMin ? `greater than ${spec.min}` : `at least ${spec.min}`;
      throw new ValidationError(`Parameter ${spec.key} must be ${bound}, got ${v}`, {
        key: spec.key,
      });
    }
    value[name] = v;
  }

  if (missing.length > 0) {
    return { ok: false, missing, flags: missing.map((key) => `${key}.unavailable`) };
  }
  return { ok: true, value, flags: [] };
}

/** Unwraps a `Resolved`, or throws `UnavailableParameterError` naming the blanks. */
export function requireResolved<T>(resolved: Resolved<T>, what: string): T {
  if (resolved.ok) return resolved.value;
  throw new UnavailableParameterError(
    `${what} cannot be computed: unavailable parameter(s) ${resolved.missing.join(', ')}`,
    { missing: resolved.missing, flags: resolved.flags },
  );
}

/** Returns a copy of `cfg` with one parameter replaced. The input is not changed. */
export function withParam(cfg: AssetConfig, key: string, param: ConfigParam): AssetConfig {
  return { ...cfg, params: { ...cfg.params, [key]: param } };
}

/** Returns a copy of `cfg` with one parameter blanked (used to test "unavailable"). */
export function withBlankParam(cfg: AssetConfig, key: string, source: string): AssetConfig {
  return withParam(cfg, key, unavailable(source));
}
