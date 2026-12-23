import {
  IntermediateLeg,
  IntermediateNotice,
  IntermediatePduTelemetry,
  IntermediatePduTelemetrySchema,
  IntermediateTopology,
} from '../schema/intermediateSchema';
import { IntermediateEvaluation } from './intermediateEngine';

export interface TelemetryDriftThresholds {
  ghostLoadAmpsThreshold?: number;
  ghostLoadWattsThreshold?: number;
  strandedPowerRatio?: number;
  strandedMinModeledWatts?: number;
  phaseLegDriftRatio?: number;
}

export interface PduTelemetryDriftReport {
  pduId: string;
  pduName: string;
  source: IntermediatePduTelemetry['source'];
  capturedAt: string;
  modeledWatts: number;
  measuredWatts: number;
  deltaWatts: number;
  strandedRecoverableKw: number;
  ghostLoadDetected: boolean;
  ghostLoadBreachesHeadroom: boolean;
  strandedPowerDetected: boolean;
  phaseLegDriftDetected: boolean;
  maxPhaseDeltaAmps: number;
  phases: Array<{
    phase: 'L1' | 'L2' | 'L3' | 'neutral' | 'DC';
    modeledAmps: number;
    measuredAmps: number;
    deltaAmps: number;
  }>;
}

export interface TelemetryDriftSummary {
  reports: PduTelemetryDriftReport[];
  ghostLoadCount: number;
  criticalHeadroomBreachCount: number;
  strandedPowerCount: number;
  phaseLegDriftCount: number;
  totalStrandedRecoverableKw: number;
  warnings: IntermediateNotice[];
}

export interface NormalizedVendorTelemetrySample {
  vendor: string;
  voltageV?: number;
  phaseAmps: { L1?: number; L2?: number; L3?: number; neutral?: number; DC?: number };
  presentStatusOnline?: boolean;
  quirksApplied: string[];
}

function asFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/**
 * Normalizes known PDU vendor SNMP/API telemetry quirks before drift analysis:
 * - Vertiv / Liebert: 16-bit integer-plus-fraction / unsigned overflow above 255V
 * - Legrand: Unit Exponent -2 scaling PresentStatus bitmasks down by 0.01
 */
export function normalizeVendorTelemetrySample(
  vendor: string,
  raw: Record<string, unknown>
): NormalizedVendorTelemetrySample {
  const vLow = vendor.trim().toLowerCase();
  const quirksApplied: string[] = [];
  const phaseAmps: NormalizedVendorTelemetrySample['phaseAmps'] = {};

  let voltageV = asFiniteNumber(raw.voltage_v ?? raw.input_voltage_v ?? raw.voltage);
  let presentStatusOnline =
    typeof raw.present_status_online === 'boolean' ? raw.present_status_online : undefined;

  if (vLow.includes('vertiv') || vLow.includes('liebert')) {
    const raw16 = asFiniteNumber(raw.voltage_16bit ?? raw.raw_voltage_16bit);
    const vInt = asFiniteNumber(raw.voltage_int);
    const vFrac = asFiniteNumber(raw.voltage_frac);
    if (raw16 !== undefined) {
      voltageV = raw16 > 1000 ? raw16 / 10 : raw16;
      quirksApplied.push('vertiv_16bit_voltage_decode');
    } else if (vInt !== undefined) {
      // Handle signed/8-bit wrap artifacts when firmware reports high voltage split into int+frac
      const adjustedInt = vInt >= 0 && vInt < 256 && raw.high_range_flag === true ? vInt + 256 : vInt;
      voltageV = adjustedInt + (vFrac !== undefined ? vFrac / 10 : 0);
      quirksApplied.push('vertiv_int_frac_voltage_decode');
    } else if (voltageV !== undefined && voltageV > 2550) {
      voltageV = voltageV / 10;
      quirksApplied.push('vertiv_scaled_tenths_voltage');
    }
  }

  if (vLow.includes('legrand')) {
    const exponent = asFiniteNumber(raw.unit_exponent ?? raw.present_status_exponent);
    const rawStatus = asFiniteNumber(raw.present_status ?? raw.present_status_raw);
    if (rawStatus !== undefined && exponent === -2) {
      // Legrand firmware can leave Unit Exponent -2 active, turning bit 1 into 0.01
      const unscaled = Math.round(rawStatus * 100);
      presentStatusOnline = unscaled > 0;
      quirksApplied.push('legrand_unit_exponent_minus2_fix');
    } else if (rawStatus !== undefined) {
      presentStatusOnline = rawStatus > 0;
    }
  }

  const l1 = asFiniteNumber(raw.l1_a ?? raw.L1 ?? raw.phase_a_amps);
  const l2 = asFiniteNumber(raw.l2_a ?? raw.L2 ?? raw.phase_b_amps);
  const l3 = asFiniteNumber(raw.l3_a ?? raw.L3 ?? raw.phase_c_amps);
  const neutral = asFiniteNumber(raw.neutral_a ?? raw.neutral ?? raw.N);
  const dc = asFiniteNumber(raw.dc_a ?? raw.DC);
  if (l1 !== undefined && l1 >= 0) phaseAmps.L1 = l1;
  if (l2 !== undefined && l2 >= 0) phaseAmps.L2 = l2;
  if (l3 !== undefined && l3 >= 0) phaseAmps.L3 = l3;
  if (neutral !== undefined && neutral >= 0) phaseAmps.neutral = neutral;
  if (dc !== undefined && dc >= 0) phaseAmps.DC = dc;

  return {
    vendor,
    voltageV,
    phaseAmps,
    presentStatusOnline,
    quirksApplied,
  };
}

/**
 * Ingests NetBox Diode / Assurance telemetry envelopes (array, { telemetry: [] }, or { items: [] }).
 */
export function parseDiodeTelemetryPayload(raw: unknown): IntermediatePduTelemetry[] {
  const candidates: unknown[] = [];
  if (Array.isArray(raw)) {
    candidates.push(...raw);
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.telemetry)) candidates.push(...obj.telemetry);
    else if (Array.isArray(obj.items)) candidates.push(...obj.items);
    else if (Array.isArray(obj.pdus)) candidates.push(...obj.pdus);
    else if (obj.pdu_id) candidates.push(obj);
  }

  return candidates.map((item) => {
    const rec = (item ?? {}) as Record<string, unknown>;
    const vendor = typeof rec.vendor === 'string' ? rec.vendor : '';
    const rawPhaseAmps =
      rec.phase_amps && typeof rec.phase_amps === 'object'
        ? (rec.phase_amps as Record<string, unknown>)
        : {};
    const normalized = vendor
      ? normalizeVendorTelemetrySample(vendor, { ...rec, ...rawPhaseAmps })
      : { phaseAmps: rawPhaseAmps as IntermediatePduTelemetry['phase_amps'] };

    const mergedPhaseAmps: IntermediatePduTelemetry['phase_amps'] = {
      ...(normalized.phaseAmps.L1 !== undefined ? { L1: Number(normalized.phaseAmps.L1) } : {}),
      ...(normalized.phaseAmps.L2 !== undefined ? { L2: Number(normalized.phaseAmps.L2) } : {}),
      ...(normalized.phaseAmps.L3 !== undefined ? { L3: Number(normalized.phaseAmps.L3) } : {}),
      ...(normalized.phaseAmps.neutral !== undefined ? { neutral: Number(normalized.phaseAmps.neutral) } : {}),
      ...(normalized.phaseAmps.DC !== undefined ? { DC: Number(normalized.phaseAmps.DC) } : {}),
    };

    return IntermediatePduTelemetrySchema.parse({
      pdu_id: String(rec.pdu_id ?? ''),
      source: rec.source ?? 'diode',
      captured_at: String(rec.captured_at ?? rec.timestamp ?? '1970-01-01T00:00:00Z'),
      phase_amps: mergedPhaseAmps,
      ...(asFiniteNumber(rec.total_active_w) !== undefined
        ? { total_active_w: asFiniteNumber(rec.total_active_w) }
        : {}),
      ...(rec.outlet_watts && typeof rec.outlet_watts === 'object'
        ? { outlet_watts: rec.outlet_watts }
        : {}),
    });
  });
}

function estimateMeasuredWatts(
  telemetry: IntermediatePduTelemetry,
  topology: IntermediateTopology,
  pduId: string
): number {
  if (telemetry.total_active_w !== undefined) {
    return telemetry.total_active_w;
  }
  const pdu = topology.pdus.find((p) => p.id === pduId);
  const feed = pdu?.upstream_id ? topology.feeds.find((f) => f.id === pdu.upstream_id) : undefined;
  const v = feed ? Math.abs(feed.voltage_v) : 415;
  const isDelta = feed?.topology === '3P_DELTA';
  const isDc = feed?.supply === 'DC' || feed?.topology === 'DC';
  const isSingle = feed?.topology === '1P_AC';

  if (isDc) {
    const dcA = telemetry.phase_amps.DC ?? telemetry.phase_amps.L1 ?? 0;
    return dcA * v;
  }
  const l1 = telemetry.phase_amps.L1 ?? 0;
  const l2 = telemetry.phase_amps.L2 ?? 0;
  const l3 = telemetry.phase_amps.L3 ?? 0;
  const pf = 0.95;
  if (isSingle) return l1 * v * pf;
  const vLeg = isDelta ? v / Math.sqrt(3) : v / Math.sqrt(3);
  return (l1 + l2 + l3) * vLeg * pf;
}

export function evaluateTelemetryDrift(
  topology: IntermediateTopology,
  evaluation: IntermediateEvaluation,
  thresholds: TelemetryDriftThresholds = {},
  externalTelemetry?: IntermediatePduTelemetry[]
): TelemetryDriftSummary {
  const ghostAmps = thresholds.ghostLoadAmpsThreshold ?? 1.5;
  const ghostWatts = thresholds.ghostLoadWattsThreshold ?? 300;
  const strandedRatio = thresholds.strandedPowerRatio ?? 0.65;
  const strandedMinW = thresholds.strandedMinModeledWatts ?? 500;
  const legDriftRatio = thresholds.phaseLegDriftRatio ?? 0.25;

  const samples = externalTelemetry ?? topology.telemetry ?? [];
  const reports: PduTelemetryDriftReport[] = [];
  const warnings: IntermediateNotice[] = [];

  for (const sample of samples) {
    const pduEval = evaluation.pdus.find((p) => p.id === sample.pdu_id);
    if (!pduEval) continue;

    const measuredWatts = estimateMeasuredWatts(sample, topology, sample.pdu_id);
    const modeledWatts = pduEval.activeWatts;
    const deltaWatts = measuredWatts - modeledWatts;

    const phases: PduTelemetryDriftReport['phases'] = [];
    let maxPhaseDeltaAmps = 0;
    let ghostBreachesLimit = false;
    const acPhasePairs: Array<{ phase: 'L1' | 'L2' | 'L3'; modeled: number; measured: number }> = [];

    if (pduEval.topology === 'DC') {
      const measured = sample.phase_amps.DC ?? sample.phase_amps.L1 ?? 0;
      const modeled = pduEval.phaseAmps.L1;
      const delta = measured - modeled;
      maxPhaseDeltaAmps = Math.max(maxPhaseDeltaAmps, delta);
      if (measured > pduEval.effectiveMainLimitAmps + 1e-4) ghostBreachesLimit = true;
      phases.push({ phase: 'DC', modeledAmps: modeled, measuredAmps: measured, deltaAmps: delta });
    } else {
      for (const leg of ['L1', 'L2', 'L3'] as const) {
        if (pduEval.topology === '1P_AC' && leg !== 'L1') continue;
        const measured = sample.phase_amps[leg] ?? 0;
        const modeled = pduEval.phaseAmps[leg];
        const delta = measured - modeled;
        maxPhaseDeltaAmps = Math.max(maxPhaseDeltaAmps, delta);
        if (sample.phase_amps[leg] !== undefined && measured > pduEval.effectiveMainLimitAmps + 1e-4) {
          ghostBreachesLimit = true;
        }
        phases.push({ phase: leg, modeledAmps: modeled, measuredAmps: measured, deltaAmps: delta });
        acPhasePairs.push({ phase: leg, modeled, measured });
      }
      if (sample.phase_amps.neutral !== undefined && pduEval.topology === '3P_WYE') {
        phases.push({
          phase: 'neutral',
          modeledAmps: pduEval.neutralAmps,
          measuredAmps: sample.phase_amps.neutral,
          deltaAmps: sample.phase_amps.neutral - pduEval.neutralAmps,
        });
      }
    }

    const ghostLoadDetected =
      maxPhaseDeltaAmps > ghostAmps || deltaWatts > ghostWatts;
    const strandedPowerDetected =
      modeledWatts > strandedMinW && measuredWatts < modeledWatts * strandedRatio;
    const strandedRecoverableKw = strandedPowerDetected
      ? Math.max(0, (modeledWatts - measuredWatts) / 1000)
      : 0;

    // Phase leg drift: total watts agree within 10% (or both > 200W), yet an individual leg diverges >25%
    const totalClose =
      Math.max(modeledWatts, measuredWatts, 1) > 200 &&
      Math.abs(deltaWatts) / Math.max(modeledWatts, measuredWatts, 1) <= 0.1;
    const phaseLegDriftDetected =
      acPhasePairs.length >= 2 &&
      totalClose &&
      acPhasePairs.some((pair) => {
        const denom = Math.max(pair.modeled, pair.measured, 1);
        return Math.abs(pair.measured - pair.modeled) >= 1.5 && Math.abs(pair.measured - pair.modeled) / denom > legDriftRatio;
      });

    if (ghostLoadDetected) {
      warnings.push({
        code: ghostBreachesLimit ? 'GHOST_LOAD_HEADROOM_BREACH' : 'GHOST_LOAD_DETECTED',
        severity: ghostBreachesLimit ? 'error' : 'warning',
        node_id: pduEval.id,
        message: ghostBreachesLimit
          ? `Ghost load on ${pduEval.name}: live metered draw (${measuredWatts.toFixed(0)}W, +${maxPhaseDeltaAmps.toFixed(1)}A peak) breaches continuous/N-1 headroom (${pduEval.effectiveMainLimitAmps.toFixed(1)}A).`
          : `Ghost load on ${pduEval.name}: live draw exceeds modeled baseline by +${Math.max(0, deltaWatts).toFixed(0)}W (+${Math.max(0, maxPhaseDeltaAmps).toFixed(1)}A). Reconcile undocumented gear in NetBox.`,
      });
    }
    if (strandedPowerDetected) {
      warnings.push({
        code: 'STRANDED_POWER_DETECTED',
        severity: 'info',
        node_id: pduEval.id,
        message: `Stranded power on ${pduEval.name}: ${strandedRecoverableKw.toFixed(2)} kW allocated in NetBox is unused (${measuredWatts.toFixed(0)}W live vs ${modeledWatts.toFixed(0)}W modeled).`,
      });
    }
    if (phaseLegDriftDetected) {
      warnings.push({
        code: 'PHASE_LEG_DRIFT',
        severity: 'warning',
        node_id: pduEval.id,
        message: `Phase leg drift on ${pduEval.name}: total load matches within 10%, but individual L1/L2/L3 currents diverge >${(legDriftRatio * 100).toFixed(0)}% (likely physical leg swap vs. NetBox docs).`,
      });
    }

    reports.push({
      pduId: pduEval.id,
      pduName: pduEval.name,
      source: sample.source,
      capturedAt: sample.captured_at,
      modeledWatts,
      measuredWatts,
      deltaWatts,
      strandedRecoverableKw,
      ghostLoadDetected,
      ghostLoadBreachesHeadroom: ghostLoadDetected && ghostBreachesLimit,
      strandedPowerDetected,
      phaseLegDriftDetected,
      maxPhaseDeltaAmps,
      phases,
    });
  }

  return {
    reports,
    ghostLoadCount: reports.filter((r) => r.ghostLoadDetected).length,
    criticalHeadroomBreachCount: reports.filter((r) => r.ghostLoadBreachesHeadroom).length,
    strandedPowerCount: reports.filter((r) => r.strandedPowerDetected).length,
    phaseLegDriftCount: reports.filter((r) => r.phaseLegDriftDetected).length,
    totalStrandedRecoverableKw: reports.reduce((s, r) => s + r.strandedRecoverableKw, 0),
    warnings,
  };
}

export type _TelemetryLegRef = IntermediateLeg;
