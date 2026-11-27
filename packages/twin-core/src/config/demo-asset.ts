/**
 * Demo asset TR-01 (physics-spec.md sections 2.4, 2.6, 3 and 10).
 *
 * Defaults (spec section 10): TUP paper, ONAF, outdoor, O2/N2 <= 0.2, unknown age.
 * The O2/N2 and age selectors are used by the gas module (W2); they are carried
 * here as plain strings because that is how the frozen `AssetConfig` contract
 * defines them.
 */
import type { AssetConfig, ConfigParam, PaperType } from '@twin/shared';
import { dgaRateConfigParams, dgaTableParams } from './dga-table';
import { ours, verified } from './params';
import { thermalTableParams } from './thermal-table';
import { w3ConfigParams } from './w3-params';
import { w4ConfigParams } from './w4-params';

const S24 = 'physics-spec.md 2.4';
const S26 = 'physics-spec.md 2.6 [S8] (single source; verify in IEC 60076-7)';
const S3 = 'physics-spec.md section 3';

function demoAssetParams(): Record<string, ConfigParam> {
  return {
    'thermal.loadLossKw': verified(160, `${S24}: open-source example [S7]`, 'kW'),
    'thermal.noLoadLossKw': verified(70, `${S24}: open-source example [S7]`, 'kW'),
    'thermal.dthetaOrK': verified(
      50.5,
      `${S24}: top-oil rise at rated load [S7]; a modern guarantee may be 60 K [S8]`,
      'K',
    ),
    'thermal.gradientRatedK': verified(
      23,
      `${S24}: winding gradient g_r at rated load [S7]; also shown in the standard's example table [S3]`,
      'K',
    ),
    'thermal.hotSpotFactorH': verified(
      1.2,
      `${S24}: hot-spot factor H [S7]; typical range 1.1 to 1.3 [S8]`,
    ),
    'thermal.ambientSurchargeK': verified(
      0,
      `${S24}: outdoor unit [S8]; the open-source example uses 10 K indoors`,
      'K',
    ),
    'thermal.maxSubstepMin': ours(
      1,
      'physics-spec.md 2.2: sub-step at 1 minute or finer; also ADR-2. Integrates aging at fine resolution',
      'min',
    ),
  };
}

function agingParams(paperType: PaperType): Record<string, ConfigParam> {
  const lNormal =
    paperType === 'TUP'
      ? verified(
          180000,
          `${S3}.3: L_normal at 110 C, two sources [S12, S14]. A recommended or user-selected value; C57.91-1995 lists 65,000 to 150,000 h as other end-of-life criteria`,
          'h',
        )
      : ours(
          180000,
          `${S3}.3 gives 180,000 h at the 110 C reference only; applied to NORMAL paper by us because the spec states no separate value`,
          'h',
        );
  return {
    'aging.tup.expConstK': verified(15000, `${S3}.2: TUP aging formula [S11, S12, S13]`, 'K'),
    'aging.tup.refTempK': verified(
      383,
      `${S3}.2: use 273 and 383 together; mixing 383 with 383.15 makes F_AA(110 C) = 1.016 [S11, S12, S13]`,
      'K',
    ),
    'aging.tup.offsetK': verified(273, `${S3}.2: use 273 and 383 together`, 'K'),
    'aging.tup.referenceHotSpotC': verified(110, `${S3}.1: TUP reference hot-spot [S9, S10]`, 'C'),
    'aging.normal.referenceHotSpotC': verified(
      98,
      `${S3}.1: normal paper reference hot-spot [S9, S10]`,
      'C',
    ),
    'aging.normal.doublingK': verified(
      6,
      `${S3}.2: V = 2^((theta_h - 98)/6), matches the Alliander library value 1.259921 at 100 C [S10]; the standard's own equation excerpt was not opened`,
      'K',
    ),
    'aging.lNormalH': lNormal,
    'aging.initialLifeConsumedPct': ours(
      0,
      'Start with no life consumed. Spec section 10 default is unknown age; the spec gives no initial consumed life',
      '%',
    ),
  };
}

function limitParams(): Record<string, ConfigParam> {
  return {
    'limits.continuous.topOilRiseK': verified(60, `${S26}: continuous at rated load, rise`, 'K'),
    'limits.continuous.hotSpotC.normal': verified(98, `${S26}: continuous, normal paper`, 'C'),
    'limits.continuous.hotSpotC.tup': verified(
      110,
      `${S26}: continuous, thermally upgraded paper`,
      'C',
    ),
    'limits.normalCyclic.topOilC': verified(105, `${S26}: normal cyclic`, 'C'),
    'limits.normalCyclic.hotSpotC': verified(120, `${S26}: normal cyclic`, 'C'),
    'limits.normalCyclic.loadPct': verified(
      150,
      `${S26}: normal cyclic, load limit for 10 to 100 MVA units`,
      '%',
    ),
    'limits.longTermEmergency.topOilC': verified(115, `${S26}: long-term emergency`, 'C'),
    'limits.longTermEmergency.hotSpotC': verified(140, `${S26}: long-term emergency`, 'C'),
    'limits.longTermEmergency.loadPct': verified(
      150,
      `${S26}: long-term emergency, load limit for 10 to 100 MVA units`,
      '%',
    ),
    'limits.shortTermEmergency.topOilC': verified(115, `${S26}: short-term emergency`, 'C'),
    'limits.shortTermEmergency.hotSpotC': verified(160, `${S26}: short-term emergency`, 'C'),
    'limits.shortTermEmergency.loadPct': verified(
      180,
      `${S26}: short-term emergency, load limit for 10 to 100 MVA units`,
      '%',
    ),
  };
}

export interface AssetOptions {
  assetId?: string;
  name?: string;
  paperType?: PaperType;
  /** One of `COOLING_MODES`. */
  cooling?: string;
  installation?: string;
  /** One of `O2N2_BASES`. */
  o2n2Basis?: string;
  /** One of `AGE_CLASSES`. */
  ageClass?: string;
  /** One of `DGA_RATE_PERIODS`. */
  ratePeriod?: string;
}

/**
 * Builds an asset configuration. Thermal and DGA table parameters follow the
 * selected cooling mode, O2/N2 basis, and age class; blank spec cells are
 * preserved as `unavailable` and reported by parameter resolvers.
 */
export function buildAssetConfig(options: AssetOptions = {}): AssetConfig {
  const paperType = options.paperType ?? 'TUP';
  const cooling = options.cooling ?? 'ONAF';
  const o2n2Basis = options.o2n2Basis ?? 'le_0.2';
  const ageClass = options.ageClass ?? 'unknown';
  const ratePeriod = options.ratePeriod ?? '4_to_9_mo';
  return {
    assetId: options.assetId ?? 'TR-01',
    name: options.name ?? 'Transformer TR-01 (simulated)',
    paperType,
    cooling,
    installation: options.installation ?? 'outdoor',
    o2n2Basis,
    ageClass,
    params: {
      ...thermalTableParams(cooling),
      ...demoAssetParams(),
      ...agingParams(paperType),
      ...limitParams(),
      ...dgaTableParams(o2n2Basis, ageClass, ratePeriod),
      ...dgaRateConfigParams(),
      ...w3ConfigParams(),
      ...w4ConfigParams(),
    },
  };
}

/** The demo asset TR-01 with the spec section 10 defaults. */
export function createDemoAssetConfig(): AssetConfig {
  return buildAssetConfig();
}
