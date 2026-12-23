import { BreakerTech, ComplianceProfile } from '../types/power';

export const PE_ENGINEERING_DISCLAIMER =
  'wyesim and netbox-wyesim are pre-commissioning electrical planning and capacity modeling tools for informational purposes only. They do not constitute certified electrical engineering advice, stamped drawings, or code-compliance verification. All physical data center power changes must be reviewed and approved by a licensed Professional Engineer (PE) or Authority Having Jurisdiction (AHJ).';

export interface ComplianceProfileMeta {
  id: ComplianceProfile;
  label: string;
  continuousLoadFactor: number;
  neutralWarnRatio: number;
  requiresCableDerating: boolean;
  summary: string;
}

export const COMPLIANCE_PROFILE_META: Record<ComplianceProfile, ComplianceProfileMeta> = {
  NEC_80: {
    id: 'NEC_80',
    label: 'NEC 210.20(A) — 80% Continuous (US)',
    continuousLoadFactor: 0.8,
    neutralWarnRatio: 0.8,
    requiresCableDerating: false,
    summary: 'Max 80% continuous load (125% OCPD sizing). Single derating rule; never double-derated.',
  },
  IEC_100: {
    id: 'IEC_100',
    label: 'IEC 60364 — 100% Rated (International)',
    continuousLoadFactor: 1.0,
    neutralWarnRatio: 1.0,
    requiresCableDerating: true,
    summary: '100% breaker rating (Ib <= In <= Iz) adjusted by cable ambient/grouping derating factor.',
  },
  BS7671: {
    id: 'BS7671',
    label: 'BS 7671 — 100% Rated (UK IET)',
    continuousLoadFactor: 1.0,
    neutralWarnRatio: 1.0,
    requiresCableDerating: true,
    summary: '100% breaker rating with cable derating (I2 <= 1.45 * Iz verification advisory).',
  },
  IS732: {
    id: 'IS732',
    label: 'IS 732 — 100% Design + Harmonic Neutral (India)',
    continuousLoadFactor: 1.0,
    neutralWarnRatio: 1.0,
    requiresCableDerating: true,
    summary: '100% design current with mandatory 150%-200% neutral sizing warning under >15% THD.',
  },
};

export function getContinuousLoadFactor(profile: ComplianceProfile): number {
  return COMPLIANCE_PROFILE_META[profile].continuousLoadFactor;
}

export function computeThermalDeratingFactorCore(
  breakerTech: BreakerTech,
  ambientTempC: number
): number {
  if (breakerTech === 'hydraulic-magnetic') {
    return 1.0;
  }
  if (ambientTempC <= 40) {
    return 1.0;
  }
  const factor = 1.0 - (ambientTempC - 40) * 0.01;
  return Math.max(0.6, Math.min(1.0, factor));
}

export interface ComplianceTripLimitInput {
  ratedAmps: number;
  breakerTech: BreakerTech;
  ambientTempC: number;
  complianceProfile?: ComplianceProfile;
  cableDeratingFactor?: number;
}

export interface ComplianceTripLimits {
  complianceProfile: ComplianceProfile;
  continuousLoadFactor: number;
  cableDeratingFactor: number;
  continuousLimitAmps: number;
  twoNCeilingAmps: number;
  deratingFactor: number;
  effectiveTripAmps: number;
}

/**
 * Single-derating continuous load calculation:
 * - NEC_80: ratedAmps * 0.80 * thermalDerating (ignores cableDeratingFactor to avoid double-derating)
 * - IEC_100 / BS7671 / IS732: ratedAmps * clamp(cableDeratingFactor, 0.5, 1.0) * thermalDerating
 */
export function computeComplianceTripLimits(
  input: ComplianceTripLimitInput
): ComplianceTripLimits {
  const complianceProfile = input.complianceProfile ?? 'NEC_80';
  const safeRated = Math.max(0, Number.isFinite(input.ratedAmps) ? input.ratedAmps : 0);
  const meta = COMPLIANCE_PROFILE_META[complianceProfile];
  const deratingFactor = computeThermalDeratingFactorCore(
    input.breakerTech,
    input.ambientTempC
  );

  const rawCable =
    input.cableDeratingFactor !== undefined && Number.isFinite(input.cableDeratingFactor)
      ? input.cableDeratingFactor
      : 1.0;
  const cableDeratingFactor = meta.requiresCableDerating
    ? Math.max(0.5, Math.min(1.0, rawCable))
    : 1.0;

  const continuousLimitAmps = safeRated * meta.continuousLoadFactor * cableDeratingFactor;
  const twoNCeilingAmps = continuousLimitAmps * 0.5;
  const effectiveTripAmps = continuousLimitAmps * deratingFactor;

  return {
    complianceProfile,
    continuousLoadFactor: meta.continuousLoadFactor,
    cableDeratingFactor,
    continuousLimitAmps,
    twoNCeilingAmps,
    deratingFactor,
    effectiveTripAmps,
  };
}

export interface NeutralEvaluationInput {
  totalNeutralAmps: number;
  neutralRatedAmps: number;
  phaseRatedAmps: number;
  maxThdRatio: number;
  complianceProfile: ComplianceProfile;
  isDeltaOrDc: boolean;
}

export interface NeutralEvaluationResult {
  neutralPct: number;
  neutralWarning: boolean;
  advisoryCodes: string[];
  advisoryMessages: string[];
}

export function evaluateNeutralThreshold(
  input: NeutralEvaluationInput
): NeutralEvaluationResult {
  if (input.isDeltaOrDc) {
    return {
      neutralPct: 0,
      neutralWarning: false,
      advisoryCodes: [],
      advisoryMessages: [],
    };
  }

  const meta = COMPLIANCE_PROFILE_META[input.complianceProfile];
  const safeNeutralRating = Math.max(0, input.neutralRatedAmps);
  const neutralPct =
    safeNeutralRating > 0 ? (input.totalNeutralAmps / safeNeutralRating) * 100 : 0;
  const thresholdAmps = safeNeutralRating * meta.neutralWarnRatio;
  let neutralWarning = input.totalNeutralAmps > thresholdAmps + 1e-4;
  const advisoryCodes: string[] = [];
  const advisoryMessages: string[] = [];

  if (
    input.complianceProfile === 'IS732' &&
    input.maxThdRatio > 0.15 + 1e-6 &&
    safeNeutralRating < input.phaseRatedAmps * 1.5 - 1e-4
  ) {
    neutralWarning = true;
    advisoryCodes.push('IS732_NEUTRAL_HARMONIC_SIZING');
    advisoryMessages.push(
      `IS 732 harmonic neutral advisory: THD ${(input.maxThdRatio * 100).toFixed(1)}% (>15%) requires neutral conductor sizing at 150%-200% of phase rating (${(input.phaseRatedAmps * 1.5).toFixed(1)}A-${(input.phaseRatedAmps * 2.0).toFixed(1)}A vs ${safeNeutralRating.toFixed(1)}A configured).`
    );
  }

  return {
    neutralPct,
    neutralWarning,
    advisoryCodes,
    advisoryMessages,
  };
}
